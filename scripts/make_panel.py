"""Build a selectivity panel config from a BoltzGen results zip.

Takes the top-ranked design out of a BoltzGen run and pairs it with the target
and its interferents, ready for scripts/selectivity_panel.py.

Run:
    python scripts/make_panel.py \
        --designs data/runs/crp-nanobody-design-15.zip \
        --name crp \
        --target "C-reactive protein:1B09_A.pdb" \
        --interferent "serum albumin:P02768.json" \
        --interferent "immunoglobulin G:P01857.json" \
        --interferent "serum amyloid A:P0DJI8.json"
"""

import argparse
import csv
import io
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TARGETS = ROOT / "data" / "targets"
PANELS = ROOT / "data" / "panels"


def top_designs(zip_path: Path, n: int = 1) -> list[dict]:
    """Pull the best designs out of a BoltzGen results archive."""
    with zipfile.ZipFile(zip_path) as z:
        names = z.namelist()
        metrics = [
            x for x in names
            if "final_ranked_designs/final_designs_metrics_" in x
            and x.endswith(".csv")
            and "complete" not in x
        ]
        if not metrics:
            metrics = [x for x in names if x.endswith("all_designs_metrics.csv")]
        if not metrics:
            raise SystemExit(f"No design metrics csv in {zip_path}")
        rows = list(csv.DictReader(io.StringIO(z.read(metrics[0]).decode())))

    def rank(r):
        try:
            return float(r.get("final_rank") or 1e9)
        except ValueError:
            return 1e9

    rows.sort(key=rank)
    out = []
    for r in rows[:n]:
        out.append(
            {
                "design_id": f"rank{r.get('final_rank', '?')}",
                "sequence": r["designed_chain_sequence"],
                "design_to_target_iptm": r.get("design_to_target_iptm"),
                "pass_filters": r.get("pass_filters"),
                "liability_score": r.get("liability_score"),
            }
        )
    return out


def _spec(arg: str) -> dict:
    """'Display name:file.pdb' or 'Display name:ACC.json'."""
    name, _, source = arg.partition(":")
    if not source:
        raise SystemExit(f"Expected 'name:file', got {arg!r}")
    key = "pdb" if source.endswith(".pdb") else "uniprot_json"
    if not (TARGETS / source).exists():
        raise SystemExit(f"Missing {TARGETS / source}")
    return {"name": name.strip(), key: source.strip()}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--designs", required=True)
    ap.add_argument("--name", required=True)
    ap.add_argument("--target", required=True)
    ap.add_argument("--interferent", action="append", required=True)
    ap.add_argument("--rank", type=int, default=1, help="which design to use (1 = best)")
    args = ap.parse_args()

    designs = top_designs(Path(args.designs), n=args.rank)
    binder = designs[args.rank - 1]

    panel = {
        "name": args.name,
        "binder": binder,
        "target": _spec(args.target),
        "interferents": [_spec(x) for x in args.interferent],
    }

    PANELS.mkdir(parents=True, exist_ok=True)
    out = PANELS / f"{args.name}.json"
    out.write_text(json.dumps(panel, indent=2))
    print(f"wrote {out}")
    print(f"  binder {binder['design_id']}, {len(binder['sequence'])} aa, "
          f"design iptm {binder['design_to_target_iptm']}")
    print(f"  target {panel['target']['name']}")
    for i in panel["interferents"]:
        print(f"  interferent {i['name']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
