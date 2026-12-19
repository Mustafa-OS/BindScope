import hashlib
import os
import uuid
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .models import (MessageRequest, UpdateRequest, RevisionRequest, SequenceRequest,
                     UniProtRequest, RemoveRecordRequest, protein_sequence, blockers)
from .providers import ProviderError, get_provider
from .guards import MessageLimits, brief_issues, fixed_result, has_override, quick_scope
from .store import Store, now

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")


def create_app(database_path=None):
    app = FastAPI(title="Biosensor intake", version="0.1.0")
    store = Store(database_path or os.getenv("DATABASE_PATH", str(ROOT / "data/biosensor.sqlite3")))
    app.state.store = store
    limits = MessageLimits()
    app.state.message_limits = limits

    @app.get("/api/health")
    def health():
        provider = os.getenv("CHAT_PROVIDER", "demo").lower()
        return {"provider": provider, "configured": provider == "demo" or
                (provider == "openai" and bool(os.getenv("OPENAI_API_KEY") and os.getenv("OPENAI_MODEL"))) or
                (provider == "claude" and bool(os.getenv("ANTHROPIC_API_KEY") and os.getenv("CLAUDE_MODEL", "claude-sonnet-5-5"))),
                "parser_connected": False, "scope": "protein–protein complex structure"}

    @app.get("/api/conversations")
    def list_conversations():
        return store.list()

    @app.post("/api/conversations", status_code=201)
    def create_conversation():
        return store.create()

    @app.get("/api/conversations/{cid}")
    def get_conversation(cid: str):
        return store.get(cid)

    @app.post("/api/conversations/{cid}/messages")
    async def send_message(cid: str, request: MessageRequest, http_request: Request):
        if not request.text.strip():
            raise HTTPException(422, "Enter a message.")
        state = store.at_revision(cid, request.revision)
        limits.check_rate(http_request.client.host if http_request.client else "local", cid)
        with limits.reserve(cid):
            try:
                immediate = quick_scope(request.text)
                result = fixed_result(state, immediate) if immediate else await get_provider().respond(state, request.text)
            except ProviderError as exc:
                raise HTTPException(502, str(exc)) from exc
            # Provider decisions cannot mutate molecular records or authorize actions.
            if result.guard_status in {"redirect", "blocked", "help"}:
                result.brief = type(result.brief).model_validate(state["brief"])
            if brief_issues(result.brief):
                result = fixed_result(state, "output_blocked")
            return save_turn(state, request, result)

    def save_turn(state, request, result):
        message_id = str(uuid.uuid4())
        state["messages"].extend([
            {"id": message_id, "role": "user", "text": request.text.strip(), "created_at": now(), "guard_status": result.guard_status},
            {"role": "assistant", "text": result.reply, "created_at": now(), "guard_status": result.guard_status}])
        changed = state["brief"] != result.brief.model_dump()
        if changed:
            state["brief_history"].append({"brief": state["brief"], "revision": state["revision"],
                                            "source": "before_chat_turn", "message_id": message_id})
            state["brief"] = result.brief.model_dump()
        return store.save(state, request.revision, invalidate=changed)

    @app.put("/api/conversations/{cid}/brief")
    def update_brief(cid: str, request: UpdateRequest):
        state = store.at_revision(cid, request.revision)
        issues = brief_issues(request.brief)
        if issues:
            raise HTTPException(422, {"message": issues[0], "blockers": issues})
        state["brief_history"].append({"brief": state["brief"], "revision": state["revision"], "source": "before_user_edit"})
        state["brief"] = request.brief.model_dump()
        return store.save(state, request.revision)

    def add_record(state, revision, role, name, sequence, source):
        if has_override(name):
            raise HTTPException(422, "Use a molecular record name without assistant instructions.")
        record = {"id": str(uuid.uuid4()), "role": role, "name": name,
                  "type": "protein", "sequence": sequence,
                  "sha256": hashlib.sha256(sequence.encode()).hexdigest(),
                  "source": source, "added_at": now(), "binding_evidence": "not_assessed"}
        # One target/candidate per prediction in v1. Replacement always invalidates confirmation.
        state["records"] = [r for r in state["records"] if r["role"] != role] + [record]
        return store.save(state, revision)

    @app.post("/api/conversations/{cid}/records/sequence")
    def add_sequence(cid: str, request: SequenceRequest):
        state = store.at_revision(cid, request.revision)
        try:
            sequence = protein_sequence(request.sequence)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        return add_record(state, request.revision, request.role, request.name.strip() or "User protein", sequence,
                          {"kind": "user_supplied", "note": "Identity and binding evidence require scientist review."})

    @app.post("/api/conversations/{cid}/records/uniprot")
    async def add_uniprot(cid: str, request: UniProtRequest):
        state = store.at_revision(cid, request.revision)
        accession = request.accession.upper()
        url = f"https://rest.uniprot.org/uniprotkb/{accession}.json"
        try:
            async with httpx.AsyncClient(timeout=25) as client:
                response = await client.get(url)
            if response.status_code == 404:
                raise HTTPException(422, "UniProt accession not found.")
            response.raise_for_status()
            entry = response.json()
            sequence = protein_sequence(entry["sequence"]["value"])
            description = entry.get("proteinDescription", {})
            name = (description.get("recommendedName") or
                    (description.get("submissionNames") or [{}])[0]).get("fullName", {}).get("value", accession)
            source = {"kind": "uniprot", "accession": accession, "url": url,
                      "primary_accession": entry["primaryAccession"],
                      "sequence_version": entry.get("entryAudit", {}).get("sequenceVersion"),
                      "organism": entry.get("organism", {}).get("scientificName"),
                      "note": "Sequence retrieved from UniProt. Binding suitability is not established."}
        except ValueError as exc:
            raise HTTPException(422, "UniProt returned an unsupported sequence or record.") from exc
        except (httpx.HTTPError, KeyError) as exc:
            raise HTTPException(502, "UniProt could not be read. Try again or supply a FASTA sequence.") from exc
        return add_record(state, request.revision, request.role, name, sequence, source)

    @app.post("/api/conversations/{cid}/records/remove")
    def remove_record(cid: str, request: RemoveRecordRequest):
        state = store.at_revision(cid, request.revision)
        state["records"] = [r for r in state["records"] if r["id"] != request.record_id]
        return store.save(state, request.revision)

    @app.post("/api/conversations/{cid}/prepare")
    def prepare(cid: str, request: RevisionRequest):
        state = store.at_revision(cid, request.revision)
        issues = blockers(state)
        if issues:
            raise HTTPException(422, {"message": "Resolve the blocking questions first.", "blockers": issues})
        records = sorted(state["records"], key=lambda r: r["role"] != "target")
        # This is the input to the future tuned parser, not a fabricated parser result.
        state["prepared"] = {"schema_version": "1.0", "guard_policy_version": 1, "status": "awaiting_parser",
                             "confirmed_at": now(), "source_revision": state["revision"],
                             "brief": state["brief"], "components": [
                                 {**r, "chain": chr(65 + i)} for i, r in enumerate(records)]}
        return store.save(state, request.revision, invalidate=False)

    dist = ROOT / "frontend/dist"
    if (dist / "assets").exists():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/", include_in_schema=False)
    def index():
        if not (dist / "index.html").exists():
            raise HTTPException(503, "Build the frontend first. See README.md.")
        return FileResponse(dist / "index.html")

    return app


app = create_app()
