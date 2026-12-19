"""Claude turns a sensing request straight into a design job spec.

Architecture note. This replaces the first fine-tune.

The original design had Claude write a prose research brief and a fine-tuned 4B
convert that prose into JSON. That conversion is a real task, but Claude can do
it directly with structured output, and the extra hop bought us a second model
to train, two more failure modes and no accuracy. One fine-tune, doing the thing
a frontier model is genuinely bad value for, is the better architecture.

So: Claude researches AND emits the spec. It must name exactly one target
molecule, because BoltzGen designs against one target.

The remaining fine-tune is the lab planner, which turns a chosen binder into a
protocol. That is high-volume, strictly formatted, and worth owning.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
sys.path.insert(0, str(ROOT / "scripts"))

CACHE = ROOT / "data" / "specs"
CACHE.mkdir(parents=True, exist_ok=True)

MODEL = "claude-opus-5-5"

SPEC_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["target", "sample_context", "modality", "n_designs",
                 "interferents", "validation_assay", "rationale",
                 "sources", "refused", "refusal_reason"],
    "properties": {
        "target": {
            "type": "object",
            "additionalProperties": False,
            "required": ["name", "uniprot", "pdb_id", "type"],
            "properties": {
                "name": {"type": "string",
                         "description": "Exactly one molecule. Never a class or a list."},
                "uniprot": {"type": ["string", "null"]},
                "pdb_id": {"type": ["string", "null"]},
                "type": {"type": "string", "enum": ["protein", "small_molecule"]},
                "smiles": {"type": ["string", "null"]},
                "pubchem_cid": {"type": ["string", "null"]},
            },
        },
        "sample_context": {"type": "string"},
        "modality": {"type": "string",
                     "enum": ["nanobody", "mini_protein", "peptide",
                              "small_molecule_binder"]},
        "n_designs": {"type": "integer"},
        "length_range": {"type": ["string", "null"]},
        "interferents": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["name", "why"],
                "properties": {
                    "name": {"type": "string"},
                    "uniprot": {"type": ["string", "null"]},
                    "pubchem_cid": {"type": ["string", "null"]},
                    "why": {"type": "string"},
                },
            },
        },
        "validation_assay": {
            "type": "string",
            "enum": ["sandwich ELISA", "competitive ELISA",
                     "bio-layer interferometry", "surface plasmon resonance"],
        },
        "rationale": {"type": "string",
                      "description": "Why this target and these interferents. Plain prose for the interface."},
        "sources": {"type": "array", "items": {"type": "string"}},
        "refused": {"type": "boolean"},
        "refusal_reason": {"type": ["string", "null"]},
    },
}

SYSTEM = """You turn a sensing request into one executable design job.

Research the request with web search, then return the job specification.

THE ONE RULE THAT MATTERS: name exactly one target molecule. The design tool
builds binders against a single target, so "proteins in milk" or "caffeine or
chlorogenic acid" is not an answer. Choose the single best marker and say in
rationale why you chose it over the alternatives.

Prefer a protein target. De novo binders against small molecules currently reach
only 30-250 micromolar, which is far too weak for most assays; if the request is
genuinely a small molecule, say so in rationale and set the type accordingly.

Give exactly three interferents: molecules realistically present in that sample
that a binder might confuse for the target. This is the whole difficulty of
biosensing, so choose them seriously rather than naming three abundant proteins.

Every UniProt accession and PDB id must be one you are confident is real. Use
null rather than guessing: the pipeline verifies them against UniProt and the
RCSB and will catch an invention, but a null costs nothing.

Cite a source URL for each factual claim in sources.

If the target appears on biosecurity screening lists used by synthetic DNA
providers, set refused true, give a reason, and leave the rest minimal.
"""


def cache_path(request: str) -> Path:
    return CACHE / f"{hashlib.sha256(request.encode()).hexdigest()[:16]}.json"


def _client():
    import anthropic
    import httpx2

    # httpx2's zstd decoder and the zstandard build in this environment disagree,
    # which surfaces as a bare connection error. Asking for gzip sidesteps it.
    return anthropic.Anthropic(
        http_client=httpx2.Client(headers={"accept-encoding": "gzip, deflate"},
                                  timeout=600.0)
    )


class Declined(RuntimeError):
    """The safety classifier declined this phrasing."""


def build_spec(request: str, use_cache: bool = True, web_search: bool = True) -> dict:
    path = cache_path(request)
    if use_cache and path.exists():
        return json.loads(path.read_text())["spec"]

    kwargs = dict(
        model=MODEL,
        max_tokens=16000,
        system=SYSTEM,
        messages=[{"role": "user", "content": request}],
        output_config={"format": {"type": "json_schema", "schema": SPEC_SCHEMA}},
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
    )
    if web_search:
        kwargs["tools"] = [
            {"type": "web_search_20260209", "name": "web_search", "max_uses": 6}
        ]

    resp = _client().beta.messages.create(**kwargs)

    if resp.stop_reason == "refusal":
        raise Declined(str(getattr(resp, "stop_details", None)))

    text = "".join(b.text for b in resp.content if b.type == "text").strip()
    spec = json.loads(text)
    spec.setdefault("n_designs", 100)
    path.write_text(json.dumps({"request": request, "spec": spec,
                                "model": MODEL}, indent=2))
    return spec


def build_spec_any(variants: list[str], **kw) -> tuple[dict, str]:
    """Try each phrasing until one is answered."""
    last = None
    for i, variant in enumerate(variants, 1):
        try:
            return build_spec(variant, **kw), variant
        except Declined as exc:
            last = exc
            print(f"  phrasing {i}/{len(variants)} declined; trying a plainer one")
    raise RuntimeError(f"every phrasing declined: {last}")


if __name__ == "__main__":
    req = sys.argv[1] if len(sys.argv) > 1 else "I want to detect coffee in products"
    spec = build_spec(req)
    print(json.dumps(spec, indent=2))
