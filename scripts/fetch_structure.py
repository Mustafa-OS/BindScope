"""Fetch a target structure from the RCSB PDB and optionally keep one chain.

BoltzGen takes a target PDB. Most clinical biomarkers already have a published
structure, so fetching is far cheaper than predicting one.

Run:  python scripts/fetch_structure.py 1B09 --chain A
"""

import argparse
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
TARGETS = ROOT / "data" / "targets"

RCSB = "https://files.rcsb.org/download/{pdb_id}.pdb"


def fetch(pdb_id: str) -> str:
    r = httpx.get(RCSB.format(pdb_id=pdb_id.upper()), timeout=60, follow_redirects=True)
    r.raise_for_status()
    return r.text


def chains_in(pdb_text: str) -> dict[str, int]:
    """Count residues per chain, protein atoms only."""
    seen: dict[str, set] = {}
    for line in pdb_text.splitlines():
        if line.startswith("ATOM"):
            chain = line[21]
            resseq = line[22:27]
            seen.setdefault(chain, set()).add(resseq)
    return {c: len(v) for c, v in sorted(seen.items())}


def keep_chain(pdb_text: str, chain: str) -> str:
    out = []
    for line in pdb_text.splitlines():
        if line.startswith(("ATOM", "HETATM", "TER")):
            if len(line) > 21 and line[21] == chain:
                out.append(line)
        elif line.startswith(("HEADER", "TITLE", "SEQRES", "END")):
            out.append(line)
    if not out or not any(l.startswith("END") for l in out):
        out.append("END")
    return "\n".join(out) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdb_id")
    ap.add_argument("--chain", help="keep only this chain")
    ap.add_argument("--name", help="output file stem (default: the PDB id)")
    args = ap.parse_args()

    text = fetch(args.pdb_id)
    counts = chains_in(text)
    print(f"{args.pdb_id.upper()}: {len(text.splitlines())} lines")
    print(f"  chains (residue counts): {counts}")

    if args.chain:
        if args.chain not in counts:
            print(f"  chain {args.chain} not found", file=sys.stderr)
            return 1
        text = keep_chain(text, args.chain)
        print(f"  kept chain {args.chain}: {counts[args.chain]} residues")

    TARGETS.mkdir(parents=True, exist_ok=True)
    stem = args.name or args.pdb_id.upper()
    suffix = f"_{args.chain}" if args.chain else ""
    path = TARGETS / f"{stem}{suffix}.pdb"
    path.write_text(text)
    print(f"  wrote {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
