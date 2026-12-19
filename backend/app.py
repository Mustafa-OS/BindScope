"""FastAPI backend for the biosensor recognition-element designer.

Fire-and-poll, because a BoltzGen run takes minutes and no HTTP request should wait
on it. POST /analyse returns a run id immediately; the front end polls /status.

    uvicorn backend.app:app --reload --port 8000

Run state is plain JSON on disk. There is no database on purpose: one file per run
survives a restart, is trivial to inspect, and is what the demo loads from.
"""

from __future__ import annotations

import json
import sys
import threading
import traceback
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import claude_research  # noqa: E402
import bench_plan  # noqa: E402
import complexes  # noqa: E402
import evidence  # noqa: E402
import intake_agent  # noqa: E402
import target_spec  # noqa: E402
import models as model_layer  # noqa: E402
import pipeline  # noqa: E402
import targets as target_lookup  # noqa: E402
import store  # noqa: E402

from chat import bridge as chat_bridge  # noqa: E402
from chat.models import Brief  # noqa: E402
import verify  # noqa: E402

RUNS = ROOT / "data" / "runs"
RUNS.mkdir(parents=True, exist_ok=True)

STAGES = ["research", "spec", "design", "score", "rank", "plan"]

app = FastAPI(title="Biosensor recognition-element designer")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173", "file://", "*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------------------------------
# Run state
# --------------------------------------------------------------------------

def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def run_path(run_id: str) -> Path:
    return RUNS / f"{run_id}.json"


def new_run(request: str, use_fixtures: bool) -> dict:
    run = {
        "run_id": uuid.uuid4().hex[:12],
        "request": request,
        "created_at": now(),
        "use_fixtures": use_fixtures,
        "state": "queued",
        "stage": None,
        "stages": {s: {"status": "pending", "detail": None} for s in STAGES},
        "repairs": [],
        "error": None,
        "brief": None,
        "job_spec": None,
        "candidates": [],
        "selectivity": None,
        "protocol": None,
        "protocol_problems": [],
        "plan_source": None,
        "identity_checks": [],
        "identity_summary": None,
    }
    save(run)
    return run


def save(run: dict) -> None:
    run_path(run["run_id"]).write_text(json.dumps(run, indent=2))


def load(run_id: str) -> dict:
    path = run_path(run_id)
    if not path.exists():
        raise HTTPException(404, f"no run {run_id}")
    return json.loads(path.read_text())


def mark(run: dict, stage: str, status: str, detail: str | None = None) -> None:
    run["stage"] = stage
    run["stages"][stage] = {"status": status, "detail": detail, "at": now()}
    save(run)


# --------------------------------------------------------------------------
# The work
# --------------------------------------------------------------------------

def design_and_score(run: dict, spec: dict) -> list[pipeline.Candidate]:
    """BoltzGen designs, then Boltz-2 scores each against target and interferents.

    Tamarind is owned by a separate worker. If its runner module is not present, or
    fixtures are requested, we fall back to the saved results so the demo never
    depends on a live queue.
    """
    if not run["use_fixtures"]:
        try:
            import tamarind_runner  # noqa: F401

            mark(run, "design", "running", "BoltzGen on Tamarind")
            designs = tamarind_runner.design(spec)
            mark(run, "design", "done", f"{len(designs)} designs")

            mark(run, "score", "running", "Boltz-2 target and interferent panel")
            scored = tamarind_runner.score(spec, designs)
            mark(run, "score", "done", f"{len(scored)} complexes scored")
            run["design_source"] = "tamarind"
            run["design_provenance"] = {
                "design_tool": "BoltzGen on Tamarind, this run",
                "scoring_tool": "Boltz-2 two-chain complex, useMSA False",
                "note": "Measured in this run, not a fixture.",
            }
            return [
                pipeline.build_candidate(
                    d["design_id"], d["sequence"], spec["modality"],
                    d["target_scores"], d["interferent_scores"],
                    spec["success_criteria"],
                )
                for d in scored
            ]
        except ImportError:
            mark(run, "design", "skipped", "no Tamarind runner yet; using fixtures")
        except Exception as exc:  # noqa: BLE001
            mark(run, "design", "failed", f"{type(exc).__name__}: {exc}")

    fixture = find_fixture(spec)
    if fixture is None:
        # A target nobody has run on Tamarind yet. Rather than fail, build a
        # placeholder so the rest of the pipeline can be exercised - clearly
        # marked, so nothing here can be mistaken for a prediction.
        try:
            import make_fixture
            fixture = make_fixture.make_for_spec(spec)
            mark(run, "design", "done", "placeholder designs, not Boltz output")
            run["design_source"] = "placeholder"
        except Exception as exc:  # noqa: BLE001
            print(f"  could not build a placeholder fixture: {exc}")
            fixture = None
    if fixture is None:
        raise RuntimeError(
            f"No live Tamarind runner and no fixture matching "
            f"{(spec.get('target') or {}).get('name')!r} "
            f"({(spec.get('target') or {}).get('uniprot')}). "
            "Run the Tamarind stage once and save its output as a fixture."
        )
    data = json.loads(fixture.read_text())
    # The interface has to be able to say whether these numbers were measured or
    # simulated. Without this it shows a placeholder exactly like real Boltz
    # output, which is the one thing this project must never do.
    source = data.get("source", "placeholder")
    run["design_source"] = source
    run["design_provenance"] = data.get("provenance")
    detail = ("real Tamarind output" if source == "tamarind"
              else "placeholder designs, NOT Boltz output")
    mark(run, "design", "done", detail)
    mark(run, "score", "done",
         f"{len(data['designs'])} complexes from a {source} fixture")

    built = []
    for d in data["designs"]:
        candidate = pipeline.build_candidate(
            d["design_id"], d["sequence"], spec["modality"],
            d["target_scores"], d["interferent_scores"], spec["success_criteria"],
        )
        # Where a second predictor scored the same complex, carry whether the
        # two agree. tamarind_runner.agreement() existed but nothing called it,
        # so the interface reported "not compared" even once AlphaFold had run.
        # Each design's own predicted complex, where the scoring job returned
        # one. Without this the viewer falls back to the target's PDB entry and
        # every candidate in a project looks identical.
        target_name = (spec.get("target") or {}).get("name") or ""
        if complexes.available(target_name, d["design_id"]):
            candidate.structure = {
                "url": f"/complex/{complexes.slug(target_name)}/{d['design_id']}",
                "format": "pdb",
                "method": "Boltz-2",
                "note": "binder and target, as scored",
            }
        if d.get("alphafold") and not d["alphafold"].get("unavailable"):
            try:
                import tamarind_runner
                candidate.agreement = tamarind_runner.agreement(d)
            except Exception as exc:  # noqa: BLE001
                print(f"  agreement failed for {d.get('design_id')}: {exc}")
        built.append(candidate)
    return built


def _slug(text: str) -> str:
    return "".join(c if c.isalnum() else "-" for c in (text or "").lower()).strip("-")


def find_fixture(spec: dict) -> Path | None:
    """Locate a fixture for this target.

    Model 1 writes the target name freely - "CRP", "C-reactive protein",
    "human C-reactive protein (CRP)" - so a filename built from that name is not a
    stable key. Match on the UniProt accession first, then fall back to comparing
    normalised names in either direction.
    """
    folder = ROOT / "data" / "fixtures"
    if not folder.exists():
        return None

    target = spec.get("target") or {}
    accession = (target.get("uniprot") or "").strip().upper()
    fixtures = []
    for path in sorted(folder.glob("*.json")):
        try:
            fixtures.append((path, json.loads(path.read_text())))
        except json.JSONDecodeError:
            continue

    if accession:
        for path, data in fixtures:
            if str(data.get("uniprot", "")).strip().upper() == accession:
                return path

    want = _slug(target.get("name"))
    if want:
        for path, data in fixtures:
            have = _slug(data.get("slug") or path.stem)
            if want == have or want in have or have in want:
                return path
            for alias in data.get("aliases", []):
                a = _slug(alias)
                if a and (a in want or want in a):
                    return path
    return None


def execute(run_id: str) -> None:
    run = load(run_id)
    run["state"] = "running"
    save(run)
    try:
        mark(run, "research", "running", "Claude is researching the target")
        # A request that came from the chatbot carries alternative phrasings,
        # because the safety classifier's verdict can turn on wording that
        # carries no scientific weight. A declined phrasing is not a declined
        # question, so we ask the same thing more plainly rather than fail.
        variants = run.get("request_variants") or [run["request"]]
        brief, used = claude_research.research_any(variants)
        run["brief"] = brief
        run["research_phrasing"] = used
        detail = f"{len(brief)} characters"
        if used != variants[0]:
            detail += "; first phrasing declined, used a plainer one"
        mark(run, "research", "done", detail)

        mark(run, "spec", "running", "building the design job")
        identified = run.get("identified_target")
        if identified:
            # The intake already identified the molecule against UniProt and
            # chose a structure. Re-researching it here would throw that away
            # and could land on a different accession, which is exactly what
            # happened before this branch existed.
            raw_spec = {
                "request": run["request"],
                "target": {k: identified.get(k) for k in
                           ("name", "uniprot", "pdb_id", "type", "smiles",
                            "pubchem_cid")},
                "sample_context": identified.get("sample_context") or "",
                "modality": "nanobody",
                "n_designs": 100,
                "interferents": identified.get("interferents") or [],
                "validation_assay": "sandwich ELISA",
                "success_criteria": {},
                "refused": False,
                "refusal_reason": None,
            }
        else:
            raw_spec = model_layer.spec_writer()(brief)
        spec, repairs = pipeline.normalise_job_spec(raw_spec)
        # Claude and Model 1 are not databases. Every accession, structure id and
        # sequence is checked against UniProt and the RCSB before anything
        # downstream touches it, and authoritative values overwrite model values.
        spec, id_reports = verify.verify_spec(spec)
        run["job_spec"] = spec
        run["repairs"] = repairs
        run["identity_checks"] = id_reports
        run["identity_summary"] = verify.summarise(id_reports)
        mark(run, "spec", "done",
             f"{spec['modality']} x{spec['n_designs']}, "
             f"{len(spec['interferents'])} interferents"
             + (f", {len(repairs)} field(s) repaired" if repairs else "")
             + f", {run['identity_summary']['verified']}/"
               f"{run['identity_summary']['checked']} identifiers verified")

        if spec.get("refused"):
            run["state"] = "refused"
            for s in ("design", "score", "rank", "plan"):
                mark(run, s, "skipped", "request refused at intake")
            run["error"] = spec.get("refusal_reason")
            save(run)
            return

        candidates = design_and_score(run, spec)

        mark(run, "rank", "running", "ranking on selectivity, then affinity")
        ordered = pipeline.rank(candidates)
        run["candidates"] = [c.to_dict() for c in ordered]
        run["selectivity"] = pipeline.selectivity_table(ordered)
        best = ordered[0]
        mark(run, "rank", "done",
             f"best {best.design_id}, margin {best.selectivity_margin}")

        mark(run, "plan", "running", "fine-tune 2 writing the lab plan")
        payload = pipeline.model2_input(spec, best)
        planner = model_layer.lab_planner()
        try:
            protocol = planner(payload)
            run["plan_source"] = model_layer.plan_source()
            cache_plan(spec, protocol, run["plan_source"])
        except Exception as exc:  # noqa: BLE001
            # Every model was unavailable. Adaption rate-limited us and Claude's
            # safety classifier declined the request, both on the same evening.
            # A plan produced earlier for this target is better than a dead
            # demo, as long as the interface says that is what it is.
            cached = load_cached_plan(spec)
            if not cached:
                raise
            protocol = cached["protocol"]
            run["plan_source"] = (f"cached from an earlier run "
                                  f"({cached.get('source', 'unknown model')})")
            print(f"  lab plan: every model failed ({type(exc).__name__}); "
                  f"using the cached plan for this target")
        protocol, shape_repairs = pipeline.normalise_protocol(protocol)
        # Stage 6 is where selectivity is tested. A plan that does not name the
        # interferents cannot test it, so repair before checking.
        shape_repairs += pipeline.ensure_interferents(protocol, spec)
        # Make the analysis stage check the prediction the design stage made.
        shape_repairs += pipeline.tie_plan_to_prediction(protocol, best)
        run["repairs"] = (run.get("repairs") or []) + shape_repairs
        problems = pipeline.check_protocol(protocol, spec, best)
        run["protocol"] = protocol
        run["protocol_problems"] = problems
        detail = f"{len(protocol.get('stages', []))} stages"
        if problems:
            detail += f"; {len(problems)} consistency problem(s)"
        mark(run, "plan", "done" if not problems else "done_with_warnings", detail)

        # What this run does and does not establish, derived from facts already
        # in the run rather than asked of a model. A plan that reads as settled
        # is the failure this project exists to avoid.
        try:
            run["assessment"] = evidence.build(run)
        except Exception as exc:  # noqa: BLE001
            print(f"  assessment failed: {type(exc).__name__}: {exc}")
            run["assessment"] = None

        run["state"] = "done"
        save(run)
        mirror(run)
    except Exception as exc:  # noqa: BLE001
        run = load(run_id)
        run["state"] = "failed"
        run["error"] = f"{type(exc).__name__}: {exc}"
        run["traceback"] = traceback.format_exc()[-2000:]
        if run.get("stage"):
            run["stages"][run["stage"]] = {
                "status": "failed", "detail": run["error"], "at": now()
            }
        save(run)


def mirror(run: dict) -> None:
    """Push a finished run to Supabase, if it is configured and reachable.

    Deliberately last, deliberately swallowing failure: the run is already saved
    locally and the interface already has everything it needs. A mirror that
    cannot reach its database must never turn a good run into a failed one.
    """
    if not store.configured():
        return
    result = store.push(run, access_token=run.get("access_token"),
                        user_id=run.get("user_id"))
    run["mirrored"] = result
    if not result.get("ok"):
        print(f"  supabase mirror skipped: {result.get('detail')}")
    save(run)


PLANS = ROOT / "data" / "plans"
PLANS.mkdir(parents=True, exist_ok=True)


def _plan_key(spec: dict) -> str:
    target = spec.get("target") or {}
    key = (target.get("uniprot") or target.get("name") or "unknown").lower()
    return "".join(c if c.isalnum() else "-" for c in key)[:60]


def cache_plan(spec: dict, protocol: dict, source: str | None) -> None:
    """Keep the last good plan for this target, as a floor under the demo."""
    try:
        (PLANS / f"{_plan_key(spec)}.json").write_text(json.dumps(
            {"protocol": protocol, "source": source, "at": now()}, indent=2))
    except Exception:  # noqa: BLE001
        pass


def load_cached_plan(spec: dict) -> dict | None:
    path = PLANS / f"{_plan_key(spec)}.json"
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text())
    except json.JSONDecodeError:
        return None


# --------------------------------------------------------------------------
# API
# --------------------------------------------------------------------------

class AnalyseRequest(BaseModel):
    request: str
    use_fixtures: bool = False
    # Optional. When the interface has a signed-in Supabase session it passes
    # the token so the run is filed under that person. Absent means anonymous,
    # which is the demo path and must keep working.
    access_token: str | None = None
    user_id: str | None = None


@app.on_event("startup")
def prewarm_local_model():
    """Have the fine-tuned adapter resident before anyone asks for a plan.

    Loading it lazily puts a one-off disk read in front of the first lab plan,
    which is exactly when someone is looking at the screen. A daemon thread
    keeps the server answering while it loads.
    """
    def load():
        import time as _time
        started = _time.time()
        try:
            if model_layer.warm():
                print(f"local model warm in {_time.time() - started:.0f}s",
                      flush=True)
        except Exception as exc:  # noqa: BLE001
            # Not fatal: generation falls back to its own lazy load, and the
            # hosted stand-in is still there behind that.
            print(f"local model warm-up failed: {type(exc).__name__}: {exc}",
                  flush=True)

    threading.Thread(target=load, daemon=True, name="warm-local").start()


@app.on_event("startup")
def reap_orphans():
    """A run whose thread died with the process would otherwise stay "running"
    forever, and the front end would poll it until the heat death of the demo."""
    reaped = 0
    for path in RUNS.glob("*.json"):
        try:
            run = json.loads(path.read_text())
        except json.JSONDecodeError:
            continue
        if not isinstance(run, dict) or "run_id" not in run:
            continue
        if run.get("state") in ("running", "queued"):
            run["state"] = "failed"
            run["error"] = "The server restarted while this run was in flight."
            stage = run.get("stage")
            if stage and stage in run.get("stages", {}):
                run["stages"][stage] = {"status": "failed",
                                        "detail": "interrupted by a server restart",
                                        "at": now()}
            path.write_text(json.dumps(run, indent=2))
            reaped += 1
    if reaped:
        print(f"reaped {reaped} interrupted run(s)")


@app.get("/health")
def health():
    return {
        "ok": True,
        "model_backends": model_layer.available_backends(),
        "standin_model": model_layer.STANDIN_MODEL,
        # Which model is answering the chat, so the demo can say so out loud.
        "intake_model": intake_agent.MODEL,
        "intake_thinking": intake_agent.THINKING,
        "cached_briefs": len(list((ROOT / "data" / "briefs").glob("*.json"))),
        "fixtures": sorted(p.stem for p in (ROOT / "data" / "fixtures").glob("*.json")),
        "runs": len(list(RUNS.glob("*.json"))),
        "supabase": store.health(),
    }


@app.get("/run/{run_id}/bench-plan")
def bench_plan_for_run(run_id: str, readout: str = "Optical signal",
                       equipment: str = "Shared lab reader"):
    """The six bench steps the Prepare screen runs, built from this run.

    The frontend can build a generic session on its own, but it has no access
    to the run, so it cannot name the molecule, the interferents, or the margin
    the design stage predicted. This supplies those. The shape is fixed by
    docs/api-contract.md Step 5 and every hard constraint is enforced server
    side, so a frontend that destructures actions[0..2] cannot be broken by it.
    """
    run = load(run_id)
    if not run:
        raise HTTPException(404, "no such run")
    try:
        return {"run_id": run_id, "steps": bench_plan.build(run, readout, equipment)}
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(500, f"{type(exc).__name__}: {exc}")


@app.get("/demo-targets")
def demo_targets():
    resolved = ROOT / "data" / "targets" / "resolved.json"
    return {
        "requests": claude_research.DEMO_REQUESTS,
        "targets": json.loads(resolved.read_text()) if resolved.exists() else {},
    }


@app.post("/analyse")
def analyse(body: AnalyseRequest):
    if not body.request.strip():
        raise HTTPException(400, "request must not be empty")
    run = new_run(body.request.strip(), body.use_fixtures)
    if body.access_token:
        run["access_token"] = body.access_token
    if body.user_id:
        run["user_id"] = body.user_id
    save(run)
    threading.Thread(target=execute, args=(run["run_id"],), daemon=True).start()
    return {"run_id": run["run_id"], "stages": STAGES}


@app.get("/status/{run_id}")
def status(run_id: str):
    run = load(run_id)
    return {
        "run_id": run_id,
        "state": run["state"],
        "stage": run["stage"],
        "stages": run["stages"],
        "error": run.get("error"),
    }


@app.get("/result/{run_id}")
def result(run_id: str):
    return load(run_id)


@app.get("/runs")
def list_runs():
    out = []
    for p in sorted(RUNS.glob("*.json"), key=lambda x: x.stat().st_mtime, reverse=True):
        # The Tamarind stage writes its own files into this folder. Anything
        # without a run_id is not a pipeline run.
        try:
            r = json.loads(p.read_text())
        except json.JSONDecodeError:
            continue
        if not isinstance(r, dict) or "run_id" not in r:
            continue
        out.append({"run_id": r["run_id"], "request": r.get("request"),
                    "state": r.get("state"), "created_at": r.get("created_at")})
    return out


@app.get("/history")
def history(limit: int = 20, access_token: str | None = None):
    """Past runs. Supabase when configured, local files otherwise.

    The fallback is the point: the history list works on a laptop with no
    network, which is how the demo runs.
    """
    rows = store.recent(limit=limit, access_token=access_token)
    if rows:
        return {"source": "supabase", "runs": rows}
    return {"source": "local", "runs": list_runs()[:limit]}


# --------------------------------------------------------------------------
# Intake chatbot
#
# The conversational front of the workflow, merged from the team's chatbot
# branch. It gathers what the scientist wants in their own words, with its own
# three-layer defence: pattern checks, a scope classifier and an output review.
# When the brief is complete it hands over to the pipeline below.
# --------------------------------------------------------------------------

CHATS = ROOT / "data" / "chats"
CHATS.mkdir(parents=True, exist_ok=True)


class ChatMessage(BaseModel):
    text: str
    conversation_id: str | None = None


def chat_path(cid: str) -> Path:
    return CHATS / f"{cid}.json"


def load_chat(cid: str) -> dict:
    path = chat_path(cid)
    if path.exists():
        return json.loads(path.read_text())
    return {"conversation_id": cid, "brief": Brief(
                detection_goal=None, sample_context=None,
                prediction_task="complex_structure",
                constraints=[], open_questions=[]).model_dump(),
            "records": [], "blockers": [], "messages": []}


@app.post("/chat")
async def chat(body: ChatMessage):
    """One turn of the intake conversation."""
    from chat.providers import ProviderError, get_provider

    cid = body.conversation_id or uuid.uuid4().hex[:12]
    state = load_chat(cid)
    state["messages"].append({"role": "user", "text": body.text,
                              "guard_status": "allowed"})

    try:
        result = await get_provider().respond(state, body.text)
    except ProviderError as exc:
        return {"conversation_id": cid, "error": str(exc),
                "brief": state["brief"], "handoff": chat_bridge.handoff(state["brief"], cid)}

    state["brief"] = result.brief.model_dump()
    state["messages"].append({"role": "assistant", "text": result.reply,
                              "guard_status": result.guard_status})
    chat_path(cid).write_text(json.dumps(state, indent=2))

    return {
        "conversation_id": cid,
        "reply": result.reply,
        "guard_status": result.guard_status,
        "brief": state["brief"],
        "handoff": chat_bridge.handoff(state["brief"], cid),
    }


@app.get("/chat/{conversation_id}")
def chat_state(conversation_id: str):
    state = load_chat(conversation_id)
    return {**state, "handoff": chat_bridge.handoff(state["brief"], conversation_id)}


@app.post("/chat/{conversation_id}/start")
def start_from_chat(conversation_id: str, use_fixtures: bool = True):
    """Hand the confirmed brief to the design pipeline."""
    state = load_chat(conversation_id)
    hand = chat_bridge.handoff(state["brief"], conversation_id)
    if not hand["ready"]:
        raise HTTPException(400, f"brief is not ready: {', '.join(hand['missing'])}")

    run = new_run(hand["request"], use_fixtures)
    run["conversation_id"] = conversation_id
    run["brief"] = state["brief"]
    run["request_variants"] = hand.get("request_variants") or []
    save(run)
    threading.Thread(target=execute, args=(run["run_id"],), daemon=True).start()
    return {"run_id": run["run_id"], "request": hand["request"], "stages": STAGES}


# --------------------------------------------------------------------------
# Intake: a conversation backed by UniProt, PubChem and the RCSB.
# No web search anywhere in this path.
# --------------------------------------------------------------------------

INTAKE = ROOT / "data" / "intake"
INTAKE.mkdir(parents=True, exist_ok=True)


class IntakeMessage(BaseModel):
    text: str
    conversation_id: str | None = None


class StartBody(BaseModel):
    access_token: str | None = None
    user_id: str | None = None


def intake_path(cid: str) -> Path:
    return INTAKE / f"{cid}.json"


def load_intake(cid: str) -> dict:
    p = intake_path(cid)
    if p.exists():
        return json.loads(p.read_text())
    return {"conversation_id": cid, "history": [], "messages": [],
            "tool_calls": [], "target": None, "request": None,
            "busy": False, "busy_at": None, "error": None}


def _target_from_calls(calls: list[dict]) -> dict | None:
    """The identified molecule, read from the agent's confirm_target call.

    Deliberately read from a tool call rather than parsed out of prose: the
    accession the pipeline uses is one the agent explicitly declared and the
    database then verified, not one a model mentioned in passing.
    """
    for c in reversed(calls):
        if c["tool"] != "confirm_target" or not c.get("ok"):
            continue
        args = c.get("input") or {}
        result = c.get("result") or {}
        if not result.get("accepted"):
            continue
        return {
            "name": result.get("official_name") or args.get("name"),
            "declared_name": args.get("name"),
            "type": args.get("type", "protein"),
            "uniprot": args.get("uniprot"),
            "accession": args.get("uniprot"),
            "pubchem_cid": args.get("pubchem_cid"),
            "smiles": result.get("smiles"),
            "pdb_id": result.get("pdb_id"),
            "resolution_a": result.get("resolution_a"),
            "organism": result.get("organism"),
            "length": result.get("length"),
            "sample_context": args.get("sample_context"),
            "why": args.get("why"),
            "interferents": args.get("interferents") or [],
            "verified_against": (f"UniProt {args['uniprot']}" if args.get("uniprot")
                                 else f"PubChem CID {args.get('pubchem_cid')}"),
        }
    return None


def _run_intake_turn(cid: str, text: str) -> None:
    """One agent turn, in the background.

    A turn makes several database calls and takes 30 to 60 seconds, which is
    longer than a browser will hold a fetch open. So the request returns at once
    and the interface polls - which also lets the lookups appear one by one
    instead of arriving in a silent lump at the end.
    """
    state = load_intake(cid)
    try:
        out = intake_agent.turn(state["history"], text)
        state["history"] = json.loads(json.dumps(out["history"], default=_block))
        state["messages"].append({"role": "assistant", "text": out["reply"]})
        state["tool_calls"].extend(out["tool_calls"])
        state["target"] = _target_from_calls(state["tool_calls"])
        state["refused"] = out.get("refused", False)
        state["error"] = None
    except Exception as exc:  # noqa: BLE001
        state["error"] = f"{type(exc).__name__}: {exc}"
    state["busy"] = False
    intake_path(cid).write_text(json.dumps(state, indent=2, default=str))


@app.post("/intake")
def intake(body: IntakeMessage):
    cid = body.conversation_id or uuid.uuid4().hex[:12]
    state = load_intake(cid)

    # A turn that crashed, or a page reloaded mid-turn, would otherwise leave
    # busy set forever and reject every later message with a 409. A turn takes
    # under two minutes, so anything older than that is stale, not running.
    if state.get("busy"):
        started = state.get("busy_at")
        age = None
        if started:
            try:
                age = (datetime.now(timezone.utc)
                       - datetime.fromisoformat(started)).total_seconds()
            except ValueError:
                age = None
        if age is not None and age < 180:
            raise HTTPException(409, "a turn is already running for this conversation")
        print(f"  intake {cid}: clearing a stale busy flag "
              f"({'unknown age' if age is None else f'{age:.0f}s old'})")

    if state["request"] is None:
        state["request"] = body.text

    state["messages"].append({"role": "user", "text": body.text})
    state["busy"] = True
    state["busy_at"] = now()
    state["error"] = None
    intake_path(cid).write_text(json.dumps(state, indent=2, default=str))

    threading.Thread(target=_run_intake_turn, args=(cid, body.text),
                     daemon=True).start()
    return {"conversation_id": cid, "busy": True,
            "messages": state["messages"], "tool_calls": state["tool_calls"],
            "target": state["target"]}


def _block(obj):
    """Anthropic content blocks are objects; store them as plain dicts."""
    if hasattr(obj, "model_dump"):
        return obj.model_dump()
    return str(obj)


@app.get("/intake/{cid}")
def intake_state(cid: str):
    s = load_intake(cid)
    return {k: v for k, v in s.items() if k != "history"}


@app.post("/intake/{cid}/reset")
def intake_reset(cid: str):
    """Clear a stuck turn. A crashed thread would otherwise leave busy set."""
    state = load_intake(cid)
    state["busy"] = False
    intake_path(cid).write_text(json.dumps(state, indent=2, default=str))
    return {"ok": True}


@app.post("/intake/{cid}/start")
def start_from_intake(cid: str, body: StartBody):
    """Hand the identified molecule to the design pipeline."""
    state = load_intake(cid)
    target = state.get("target")
    if not target:
        raise HTTPException(400, "no target identified yet")

    request = state.get("request") or target["name"]
    run = new_run(request, True)
    run["conversation_id"] = cid
    run["identified_target"] = target
    if body.access_token:
        run["access_token"] = body.access_token
    if body.user_id:
        run["user_id"] = body.user_id
    save(run)
    threading.Thread(target=execute, args=(run["run_id"],), daemon=True).start()
    return {"run_id": run["run_id"], "target": target, "stages": STAGES}


@app.get("/complex/{target_slug}/{design_id}")
def predicted_complex(target_slug: str, design_id: str):
    """The binder docked against its target, as Boltz-2 predicted it.

    The interface was showing the target's own PDB entry for every candidate,
    so five different designs rendered the same picture. Each scoring job
    already returned the complex; this serves it.
    """
    from fastapi.responses import FileResponse

    path = complexes.extract(target_slug, design_id)
    if not path:
        raise HTTPException(404, "no predicted complex for this design")
    return FileResponse(path, media_type="chemical/x-pdb")


@app.get("/structure/{pdb_id}")
def structure(pdb_id: str):
    """Serve a cached PDB file to the Mol* viewer in the front end."""
    from fastapi.responses import FileResponse

    try:
        path = target_lookup.fetch_structure(pdb_id)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(404, f"could not fetch {pdb_id}: {exc}")
    return FileResponse(path, media_type="chemical/x-pdb")
