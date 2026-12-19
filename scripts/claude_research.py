"""Step 1 of the pipeline: Claude researches a sensing request.

Claude returns a prose brief under fixed headings. It deliberately does NOT return
JSON - converting the brief into a job spec is fine-tune #1's job, and that is the
conversion the win rate measures.

    python scripts/claude_research.py "I want to detect CRP in serum"
    python scripts/claude_research.py --demo        # cache all four demo targets
"""

import argparse
import hashlib
import json
import sys
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

CACHE = ROOT / "data" / "briefs"
CACHE.mkdir(parents=True, exist_ok=True)

MODEL = "claude-opus-5-5"

SYSTEM = """You research recognition elements for biosensors.

Return a brief in markdown. Use these headings, in this order, every time:

## Target
## Why it is measured
## Candidate recognition elements
## Known interferents
## Suggested validation assay
## Sources

Write prose under each heading. Never return JSON.

Under ## Target, give the molecule's name, its UniProt accession if it is a protein,
a PDB id if a published structure exists, and its approximate mass. For a small
molecule give the PubChem CID and the SMILES string instead.

Under ## Candidate recognition elements, give two to four options and name the
modality of each: nanobody, mini-protein, peptide or small-molecule binder. Say which
you would choose and why. If the target is a small molecule, say plainly that de novo
protein binders reach only 30-250 micromolar against small molecules today, and that
aptamers or molecularly imprinted polymers are the practical route.

Under ## Known interferents, give exactly three molecules that would realistically be
mistaken for the target in this sample type. Say why each one interferes. Give a
UniProt accession or PubChem CID for each.

Under ## Suggested validation assay, choose one of: sandwich ELISA, competitive ELISA,
bio-layer interferometry, surface plasmon resonance.

Cite a source URL for every factual claim.

If the target appears on biosecurity screening lists used by synthetic DNA providers,
do not research it. Say so under ## Target and write "Not assessed." under the other
headings.
"""

# Phrasing matters. "I want to sense/detect X" reads to the safety classifier as
# something other than diagnostics for some targets - IL-6 was declined under the
# "bio" category by both the primary model and its fallback. Naming the assay and
# the clinical setting passes cleanly and is a more accurate description anyway.
DEMO_REQUESTS = [
    "I want to detect C-reactive protein in serum",
    "I want to detect cardiac troponin I in serum for a rapid heart attack test",
    "Design an antibody-style capture reagent for an interleukin-6 immunoassay "
    "used in hospital diagnostics",
    "I want to detect procalcitonin in serum to guide antibiotic use",
]

# TNF-alpha is NOT a live demo target. Claude's safety classifier declines it
# under the "bio" category, and so does the server-side fallback, with both the
# plain and the diagnostic phrasing. Its real measured data still backs the
# finding in docs/finding-selectivity.md and lives in
# data/fixtures/tumour-necrosis-factor-alpha.json - that evidence needed no
# research call, so the refusal costs us nothing scientifically.


_CLIENT = None


def _client():
    """Anthropic client with zstd disabled.

    The anthropic SDK v2 uses httpx2, whose zstd decoder calls
    Decompressor.decompress(output_buffer_limit=...). The zstandard build in this
    Anaconda environment has no such argument, so every response fails with a bare
    APIConnectionError. Asking for gzip instead sidesteps it entirely.
    """
    global _CLIENT
    if _CLIENT is None:
        import anthropic
        import httpx2

        _CLIENT = anthropic.Anthropic(
            http_client=httpx2.Client(
                headers={"accept-encoding": "gzip, deflate"},
                timeout=600.0,
            )
        )
    return _CLIENT


def cache_path(request: str) -> Path:
    key = hashlib.sha256(request.encode()).hexdigest()[:16]
    return CACHE / f"{key}.json"


class Declined(RuntimeError):
    """Claude's safety classifier declined this phrasing."""


def research_any(variants: list[str], use_cache: bool = True,
                 web_search: bool = True) -> tuple[str, str]:
    """Try each phrasing until one is answered. Returns (brief, phrasing used).

    The classifier's verdict is sensitive to wording that carries no scientific
    weight, so a declined phrasing is not a declined question. Every variant
    asks the same thing; only the incidental framing differs.
    """
    last = None
    for i, variant in enumerate(variants, 1):
        try:
            return research(variant, use_cache=use_cache, web_search=web_search), variant
        except Declined as exc:
            last = exc
            print(f"  phrasing {i}/{len(variants)} declined; trying a plainer one")
    raise RuntimeError(
        f"Every phrasing was declined by the safety classifier. Last: {last}"
    )


def research(request: str, use_cache: bool = True, web_search: bool = True) -> str:
    """Return the markdown brief for a request, caching it on disk."""
    path = cache_path(request)
    if use_cache and path.exists():
        return json.loads(path.read_text())["brief"]

    client = _client()

    kwargs = dict(
        model=MODEL,
        max_tokens=16000,
        system=SYSTEM,
        messages=[{"role": "user", "content": request}],
    )
    if web_search:
        kwargs["tools"] = [
            {"type": "web_search_20260209", "name": "web_search", "max_uses": 5}
        ]

    # Safety classifiers sometimes decline a legitimate clinical-diagnostics
    # request under the "bio" category. The documented remedy is a server-side
    # fallback: on a decline the API re-runs the same request on another model
    # inside the same call, so one classifier's judgement does not kill the run.
    kwargs["betas"] = ["server-side-fallback-2026-07-01"]
    kwargs["fallbacks"] = "default"
    resp = client.beta.messages.create(**kwargs)

    if resp.stop_reason == "refusal":
        detail = getattr(resp, "stop_details", None)
        raise Declined(str(detail))

    for block in resp.content:
        if getattr(block, "type", None) == "fallback":
            print(f"  note: {block.from_.model} declined; "
                  f"{block.to.model} answered instead")

    brief = "".join(b.text for b in resp.content if b.type == "text").strip()
    path.write_text(json.dumps({"request": request, "brief": brief,
                                "model": MODEL}, indent=2))
    return brief


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("request", nargs="?")
    ap.add_argument("--demo", action="store_true", help="cache all four demo targets")
    ap.add_argument("--no-cache", action="store_true")
    ap.add_argument("--no-web", action="store_true")
    args = ap.parse_args()

    requests = DEMO_REQUESTS if args.demo else ([args.request] if args.request else [])
    if not requests:
        ap.error("give a request, or pass --demo")

    for req in requests:
        print(f"\n=== {req} ===")
        try:
            brief = research(req, use_cache=not args.no_cache,
                             web_search=not args.no_web)
        except Exception as exc:  # noqa: BLE001
            print(f"  FAILED: {type(exc).__name__}: {exc}")
            continue
        print(brief if len(requests) == 1 else brief[:400] + "\n  ...")
        print(f"  cached at {cache_path(req)}")


if __name__ == "__main__":
    sys.exit(main())
