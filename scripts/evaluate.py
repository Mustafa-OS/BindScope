"""Evaluate a fine-tune against its base model on held-out rows.

This produces the table that makes the Adaption claim credible. Adaption reports a
win rate from its own judge; these are four deterministic checks anyone can re-run.

    python scripts/evaluate.py --model 1 --backend hosted --limit 20
    python scripts/evaluate.py --model 1 --backend local  --limit 100

Checks, in increasing order of how much they matter:
  parses          the reply is valid JSON at all
  schema          every required field is present
  enum_valid      closed-vocabulary fields hold allowed values
  no_invention    every interferent named in the output appears in the input
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import models as model_layer  # noqa: E402
import pipeline  # noqa: E402

csv.field_size_limit(10 ** 7)

REQUIRED_1 = ["request", "target", "sample_context", "modality", "n_designs",
              "interferents", "jobs", "validation_assay", "success_criteria",
              "refused"]
REQUIRED_2 = ["design_id", "goal", "skill_level", "containment",
              "validation_assay", "total_working_days", "stages", "controls",
              "safety_notes"]

EQUIPMENT = {
    "computer", "water bath", "incubator", "shaking incubator", "microcentrifuge",
    "benchtop centrifuge", "spectrophotometer", "sonicator", "FPLC system",
    "gravity column", "SDS-PAGE rig", "plate reader", "plate washer", "pipettes",
    "vortex mixer", "magnetic stirrer", "pH meter", "analytical balance",
    "fume hood", "fridge", "minus 20 freezer", "minus 80 freezer", "ice machine",
    "BLI instrument", "SPR instrument",
}


def load_rows(path: Path, limit: int | None):
    rows = list(csv.DictReader(path.open()))
    return rows[:limit] if limit else rows


def check_model1(out: dict, prompt: str) -> dict:
    res = {"schema": all(k in out for k in REQUIRED_1)}
    target = out.get("target") or {}
    res["enum_valid"] = (
        str(target.get("type")) in pipeline.VALID_TARGET_TYPES
        and out.get("modality") in pipeline.VALID_MODALITIES
        and out.get("validation_assay") in pipeline.VALID_ASSAYS
    )
    low = prompt.lower()
    names = [str(i.get("name", "")) for i in (out.get("interferents") or [])]
    res["no_invention"] = bool(names) and all(
        n.lower() in low for n in names if n
    )
    return res


def check_model2(out: dict, prompt: str) -> dict:
    res = {"schema": all(k in out for k in REQUIRED_2)}
    stages = out.get("stages") or []
    res["enum_valid"] = (
        len(stages) == 7
        and out.get("validation_assay") in pipeline.VALID_ASSAYS
        and str(out.get("containment")) in {"BSL-1", "BSL-2"}
    )
    equipment = {e for s in stages if isinstance(s, dict)
                 for e in (s.get("equipment") or [])}
    res["no_invention"] = bool(equipment) and equipment <= EQUIPMENT
    return res


def evaluate(model_num: str, backend: str, limit: int | None, test_file: Path):
    rows = load_rows(test_file, limit)
    runner = (model_layer.spec_writer(backend) if model_num == "1"
              else model_layer.lab_planner(backend))
    check = check_model1 if model_num == "1" else check_model2

    totals = {"parses": 0, "schema": 0, "enum_valid": 0, "no_invention": 0}
    failures = []

    for i, row in enumerate(rows, 1):
        prompt = row.get("enhanced_prompt") or row.get("prompt") or ""
        try:
            out = runner(prompt if model_num == "1" else json.loads(prompt))
        except Exception as exc:  # noqa: BLE001
            failures.append({"row": i, "error": f"{type(exc).__name__}: {exc}"})
            print(f"  [{i:>3}/{len(rows)}] parse FAILED")
            continue
        totals["parses"] += 1
        res = check(out, prompt)
        for k, v in res.items():
            totals[k] += int(bool(v))
        bad = [k for k, v in res.items() if not v]
        print(f"  [{i:>3}/{len(rows)}] ok" + (f"  failed: {','.join(bad)}" if bad else ""))

    n = len(rows)
    return {
        "model": model_num,
        "backend": backend,
        "rows": n,
        "scores": {k: {"count": v, "pct": round(100 * v / n, 1)} for k, v in totals.items()},
        "failures": failures[:10],
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", choices=["1", "2"], required=True)
    ap.add_argument("--backend", default="hosted",
                    choices=["hosted", "local", "local_base", "local_base_instructed"])
    ap.add_argument("--limit", type=int, default=20)
    ap.add_argument("--test-file")
    ap.add_argument("--out")
    args = ap.parse_args()

    tag = "intake" if args.model == "1" else "labplan"
    test_file = Path(args.test_file) if args.test_file else (
        ROOT / "data" / "generated" / f"{tag}-v1_test.csv")
    if not test_file.exists():
        sys.exit(f"No test file at {test_file}. Pass --test-file.")

    report = evaluate(args.model, args.backend, args.limit, test_file)
    print("\n" + json.dumps(report["scores"], indent=2))

    out = Path(args.out) if args.out else (
        ROOT / "data" / "generated" / f"eval_model{args.model}_{args.backend}.json")
    out.write_text(json.dumps(report, indent=2))
    print(f"\nwritten to {out}")


if __name__ == "__main__":
    main()
