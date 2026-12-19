"""Run BoltzGen and Boltz-2 for real against a protein target, and write the
result as a fixture marked source="tamarind".

This is how a demo target stops being simulated. Everything downstream - the
candidate list, the selectivity margins, the ranking - then shows measured
numbers instead of a placeholder distribution.

    python scripts/run_real.py --uniprot P18573 --name "Alpha/beta-gliadin MM1" \
        --interferent P21292 --interferent P10388 --interferent P17314 \
        --job gliadin-n100

Proteins only. BoltzGen reaches 30-250 micromolar against small molecules,
which is too weak to build a sensor on, so a small-molecule target is refused
rather than quietly designed for.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import date
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
sys.path.insert(0, str(ROOT / "scripts"))

import databases as db          # noqa: E402
import pipeline                 # noqa: E402
import tamarind_runner as tr    # noqa: E402
import verify                   # noqa: E402

FIX = ROOT / "data" / "fixtures"
FIX.mkdir(parents=True, exist_ok=True)


def describe(accession: str) -> dict:
    """Name, structure and sequence for one protein, straight from the databases."""
    entry = db.uniprot_entry(accession)
    best = None
    try:
        best = db.rcsb_best_structure(accession)
    except Exception:  # noqa: BLE001
        pass
    return {
        "name": entry.get("name"),
        "uniprot": accession,
        "type": "protein",
        "pdb_id": (best or {}).get("pdb_id"),
        "resolution_a": (best or {}).get("resolution_a"),
        "sequence": entry.get("sequence"),
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--uniprot", required=True)
    ap.add_argument("--name")
    ap.add_argument("--interferent", action="append", default=[],
                    help="UniProt accession; repeat for each one")
    ap.add_argument("--job", required=True, help="Tamarind job name")
    ap.add_argument("--designs", type=int, default=100)
    ap.add_argument("--budget", type=int, default=10)
    ap.add_argument("--top-k", type=int, default=5)
    ap.add_argument("--modality", default="nanobody")
    args = ap.parse_args()

    print(f"[{time.strftime('%H:%M:%S')}] looking up {args.uniprot}", flush=True)
    target = describe(args.uniprot)
    if args.name:
        target["name"] = args.name
    if not target.get("pdb_id"):
        sys.exit(f"{args.uniprot} has no experimental structure - BoltzGen needs one")
    print(f"  target: {target['name']} / {target['pdb_id']} "
          f"at {target['resolution_a']} A, {len(target['sequence'] or '')} aa", flush=True)

    interferents = []
    for acc in args.interferent:
        i = describe(acc)
        interferents.append(i)
        print(f"  interferent: {i['name']} ({acc})", flush=True)

    raw = {
        "request": f"detect {target['name']}",
        "target": target,
        "sample_context": "",
        "modality": args.modality,
        "n_designs": args.designs,
        "interferents": interferents,
        "validation_assay": "sandwich ELISA",
        "success_criteria": {},
        "refused": False,
        "refusal_reason": None,
    }
    spec, repairs = pipeline.normalise_job_spec(raw)
    spec, reports = verify.verify_spec(spec)
    bad = [r for r in reports if not r.get("ok", True)]
    if bad:
        print(f"  verification flagged {len(bad)}: "
              f"{[r.get('field') or r.get('name') for r in bad]}", flush=True)

    print(f"[{time.strftime('%H:%M:%S')}] BoltzGen: {args.designs} designs, "
          f"job {args.job!r} - this is the long part", flush=True)
    designs = tr.design(spec, num_designs=args.designs, budget=args.budget)
    if not designs:
        sys.exit("BoltzGen returned no designs")
    passing = [d for d in designs if d.get("pass_filters")]
    print(f"[{time.strftime('%H:%M:%S')}] {len(designs)} designs, "
          f"{len(passing)} passed BoltzGen's own filters", flush=True)

    print(f"[{time.strftime('%H:%M:%S')}] Boltz-2: scoring the top {args.top_k} "
          f"against the target and {len(interferents)} interferents", flush=True)
    scored = tr.score(spec, designs, top_k=args.top_k)

    slug = "".join(c if c.isalnum() else "-"
                   for c in (target["name"] or "target").lower()).strip("-")[:48]
    payload = {
        "slug": slug,
        "uniprot": args.uniprot,
        "aliases": [target["name"]],
        "source": "tamarind",
        "provenance": {
            "design_job": args.job,
            "design_tool": f"BoltzGen, {args.modality}, numDesigns {args.designs}, "
                           f"budget {args.budget}",
            "scoring_tool": "Boltz-2 two-chain complex, useMSA False",
            "measured": str(date.today()),
            "note": "Real Tamarind output. Not simulated.",
        },
        "interferents": [i["name"] for i in interferents],
        "designs": scored,
    }
    path = FIX / f"{slug}.json"
    path.write_text(json.dumps(payload, indent=2, default=str))
    print(f"[{time.strftime('%H:%M:%S')}] wrote {path}", flush=True)
    print(f"  {len(scored)} scored designs, source=tamarind", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
