"""Build a complete pipeline run from a measured fixture, for the demo projects.

The app needs projects that open on real numbers. A normal run starts with a
Claude research brief, which is fine for most targets but refused outright for
some - TNF-alpha among them - and is pointless anyway when the design work has
already been done and measured.

This skips only the research step. Everything after it is the ordinary
pipeline: the same verification, the same ranking, the same selectivity table,
the same local fine-tune writing the plan, the same repairs and the same
assessment. So a seeded run is a real run, and the interface reports it as
measured because it is.

    python scripts/seed_run.py --fixture alpha-beta-gliadin-mm1
    python scripts/seed_run.py --all          # every measured fixture
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
sys.path.insert(0, str(ROOT / "scripts"))

import complexes                # noqa: E402
import databases as db          # noqa: E402
import evidence                 # noqa: E402
import models as model_layer    # noqa: E402
import pipeline                 # noqa: E402
import verify                   # noqa: E402

FIX = ROOT / "data" / "fixtures"
RUNS = ROOT / "data" / "runs"
RUNS.mkdir(parents=True, exist_ok=True)


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def mark(run: dict, stage: str, status: str, detail: str = "") -> None:
    run.setdefault("stages", {})[stage] = {"status": status, "detail": detail,
                                           "at": now()}
    run["stage"] = stage


def resolve_interferent(name: str) -> dict:
    """Give each interferent its accession, so the panel is auditable too."""
    try:
        hits = db.uniprot_search(name, 1)
    except Exception:  # noqa: BLE001
        hits = []
    if hits:
        return {"name": name, "uniprot": hits[0].get("accession")}
    return {"name": name}


def build(slug: str) -> str:
    data = json.loads((FIX / f"{slug}.json").read_text())
    if data.get("source") != "tamarind":
        raise SystemExit(f"{slug} is {data.get('source')!r}, not measured - "
                         f"seeding it would put simulated numbers behind a "
                         f"demo project")

    accession = data.get("uniprot")
    entry = db.uniprot_entry(accession)
    best = db.rcsb_best_structure(accession) or {}
    name = (data.get("aliases") or [entry.get("name")])[0]

    run_id = uuid.uuid4().hex[:12]
    run = {
        "run_id": run_id,
        "request": f"detect {name}",
        "created_at": now(),
        "state": "running",
        "use_fixtures": True,
        "stages": {},
        "repairs": [],
        "protocol_problems": [],
    }
    print(f"  {slug}: run {run_id}", flush=True)

    mark(run, "research", "skipped",
         "seeded from a measured fixture; no research call")

    raw_spec = {
        "request": run["request"],
        "target": {"name": name, "uniprot": accession, "type": "protein",
                   "pdb_id": best.get("pdb_id"),
                   "resolution_a": best.get("resolution_a")},
        "sample_context": data.get("sample_context") or "",
        "modality": "nanobody",
        "n_designs": len(data["designs"]),
        "interferents": [resolve_interferent(n) for n in data["interferents"]],
        "validation_assay": "sandwich ELISA",
        "success_criteria": {},
        "refused": False,
        "refusal_reason": None,
    }
    spec, repairs = pipeline.normalise_job_spec(raw_spec)
    spec, reports = verify.verify_spec(spec)
    run["job_spec"] = spec
    run["identifier_reports"] = reports
    verified = sum(1 for r in reports if r.get("ok"))
    mark(run, "spec", "done",
         f"nanobody x{len(data['designs'])}, {len(spec['interferents'])} "
         f"interferents, {verified}/{len(reports)} identifiers verified")

    mark(run, "design", "done", "real Tamarind output")
    run["design_source"] = "tamarind"
    run["design_provenance"] = data.get("provenance")

    candidates = []
    for d in data["designs"]:
        c = pipeline.build_candidate(
            d["design_id"], d["sequence"], spec["modality"],
            d["target_scores"], d["interferent_scores"], spec["success_criteria"])
        if complexes.available(name, d["design_id"]):
            c.structure = {
                "url": f"/complex/{complexes.slug(name)}/{d['design_id']}",
                "format": "pdb",
                "method": "Boltz-2",
                "note": "binder and target, as scored",
            }
        if d.get("alphafold") and not d["alphafold"].get("unavailable"):
            import tamarind_runner
            c.agreement = tamarind_runner.agreement(d)
        candidates.append(c)
    mark(run, "score", "done", f"{len(candidates)} complexes from Tamarind")

    ranked = pipeline.rank(candidates)
    run["candidates"] = [c.__dict__ | {"length": c.length} for c in ranked]
    run["selectivity"] = pipeline.selectivity_table(ranked)
    best_candidate = ranked[0]
    mark(run, "rank", "done",
         f"best {best_candidate.design_id}, margin "
         f"{best_candidate.selectivity_margin:+.3f}")

    print(f"    writing the lab plan on the local fine-tune...", flush=True)
    t0 = time.time()
    protocol = model_layer.lab_planner()(
        pipeline.model2_input(spec, best_candidate))
    run["plan_source"] = model_layer.plan_source()
    protocol, shape = pipeline.normalise_protocol(protocol)
    shape += pipeline.ensure_interferents(protocol, spec)
    shape += pipeline.tie_plan_to_prediction(protocol, best_candidate)
    run["repairs"] = repairs + shape
    run["protocol"] = protocol
    run["protocol_problems"] = pipeline.check_protocol(protocol, spec,
                                                       best_candidate)
    mark(run, "plan", "done", f"{len(protocol.get('stages', []))} stages")
    print(f"    plan in {time.time() - t0:.0f}s by {run['plan_source']}",
          flush=True)

    run["assessment"] = evidence.build(run)
    run["state"] = "done"
    (RUNS / f"{run_id}.json").write_text(json.dumps(run, indent=2, default=str))
    print(f"    {len(ranked)} candidates, best {best_candidate.design_id} "
          f"at {best_candidate.selectivity_margin:+.3f}", flush=True)
    return run_id


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--fixture")
    ap.add_argument("--all", action="store_true")
    args = ap.parse_args()

    slugs = []
    if args.all:
        for path in sorted(FIX.glob("*.json")):
            try:
                if json.loads(path.read_text()).get("source") == "tamarind":
                    slugs.append(path.stem)
            except Exception:  # noqa: BLE001
                continue
    elif args.fixture:
        slugs = [args.fixture]
    else:
        ap.error("give --fixture <slug> or --all")

    out = {}
    for slug in slugs:
        try:
            out[slug] = build(slug)
        except Exception as exc:  # noqa: BLE001
            print(f"  {slug}: FAILED {type(exc).__name__}: {exc}", flush=True)

    path = ROOT / "data" / "generated" / "seeded_runs.json"
    path.write_text(json.dumps(out, indent=2))
    print(f"\n  {len(out)} run(s) seeded -> {path}")
    for slug, rid in out.items():
        print(f"    {slug:<40} {rid}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
