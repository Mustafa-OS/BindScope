"""Optional Supabase mirror for pipeline runs.

Every function here is allowed to fail. The local JSON file written by the
backend is the source of truth; this pushes a copy to Supabase so the interface
can show a history and so runs survive the laptop. If Supabase is not
configured, is down, or rejects the write, the product carries on exactly as
before and the failure is recorded on the run rather than raised.

That is deliberate. A live demo must not depend on a third-party service being
up at the moment you present.

Configure with, in .env:
    SUPABASE_URL=https://<project>.supabase.co
    SUPABASE_ANON_KEY=...
    SUPABASE_SERVICE_KEY=...      # optional, server-side writes bypass RLS
"""

from __future__ import annotations

import os
from pathlib import Path

import httpx
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

URL = (os.environ.get("SUPABASE_URL") or "").rstrip("/")
ANON = os.environ.get("SUPABASE_ANON_KEY") or ""
SERVICE = os.environ.get("SUPABASE_SERVICE_KEY") or ""

TIMEOUT = 8.0


def configured() -> bool:
    return bool(URL and (SERVICE or ANON))


def _key() -> str:
    return SERVICE or ANON


def _headers(access_token: str | None = None) -> dict:
    """A user's access token makes the write theirs; otherwise it is anonymous."""
    return {
        "apikey": _key(),
        "Authorization": f"Bearer {access_token or _key()}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }


def summarise_run(run: dict) -> dict:
    """Flatten a run into the columns the history list needs."""
    spec = run.get("job_spec") or {}
    target = spec.get("target") or {}
    candidates = run.get("candidates") or []
    best = candidates[0] if candidates else {}
    ident = run.get("identity_summary") or {}

    fixture_source = None
    detail = ((run.get("stages") or {}).get("design") or {}).get("detail") or ""
    if "fixture" in detail.lower():
        fixture_source = "fixture"
    elif detail:
        fixture_source = "tamarind"

    return {
        "run_id": run.get("run_id"),
        "request": run.get("request") or "",
        "state": run.get("state") or "unknown",
        "target_name": target.get("name"),
        "target_uniprot": target.get("uniprot"),
        "modality": spec.get("modality"),
        "best_design_id": best.get("design_id"),
        "best_target_iptm": best.get("target_iptm"),
        "best_margin": best.get("selectivity_margin"),
        "candidate_count": len(candidates),
        "used_fixtures": bool(run.get("use_fixtures", True)),
        "fixture_source": fixture_source,
        "identifiers_checked": ident.get("checked"),
        "identifiers_verified": ident.get("verified"),
        "payload": run,
    }


def push(run: dict, access_token: str | None = None, user_id: str | None = None) -> dict:
    """Mirror one run. Never raises. Returns {ok, detail}."""
    if not configured():
        return {"ok": False, "detail": "supabase not configured"}
    row = summarise_run(run)
    if user_id:
        row["user_id"] = user_id
    try:
        r = httpx.post(
            f"{URL}/rest/v1/runs",
            headers=_headers(access_token),
            json=[row],
            timeout=TIMEOUT,
        )
        if r.status_code >= 400:
            return {"ok": False, "detail": f"{r.status_code} {r.text[:200]}"}
        return {"ok": True, "detail": "mirrored"}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "detail": f"{type(exc).__name__}: {exc}"}


def recent(limit: int = 20, access_token: str | None = None) -> list[dict]:
    """History for the interface. Returns [] rather than raising."""
    if not configured():
        return []
    try:
        r = httpx.get(
            f"{URL}/rest/v1/runs",
            headers={**_headers(access_token), "Prefer": "count=none"},
            params={"select": "run_id,request,state,created_at,target_name,"
                              "best_design_id,best_margin,candidate_count",
                    "order": "created_at.desc", "limit": str(limit)},
            timeout=TIMEOUT,
        )
        return r.json() if r.status_code < 400 else []
    except Exception:  # noqa: BLE001
        return []


def health() -> dict:
    if not configured():
        return {"configured": False}
    try:
        r = httpx.get(f"{URL}/rest/v1/runs",
                      headers=_headers(), params={"select": "run_id", "limit": "1"},
                      timeout=TIMEOUT)
        return {"configured": True, "reachable": r.status_code < 400,
                "status": r.status_code}
    except Exception as exc:  # noqa: BLE001
        return {"configured": True, "reachable": False,
                "error": f"{type(exc).__name__}"}


if __name__ == "__main__":
    import json
    print(json.dumps(health(), indent=2))
    if configured():
        print(f"{len(recent())} runs visible")
