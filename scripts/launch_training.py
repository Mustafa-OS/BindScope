"""Launch an AutoScientist fine-tuning run.

    python scripts/launch_training.py --list              # show trainable base models
    python scripts/launch_training.py --model 1           # dry run, prints the config
    python scripts/launch_training.py --model 1 --go      # launch
    python scripts/launch_training.py --status <run_id>   # check a run
"""

import argparse
import json
import sys
from pathlib import Path

from adaption import Adaption
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
OUT = ROOT / "data" / "generated"

# Matched case-insensitively against model id and display name, best first.
BASE_PREFERENCE = ["qwen3.5-4b", "qwen3_5-4b", "qwen3.5 4b", "qwen-3.5-4b", "qwen3.5-9b"]


def list_models(client):
    models = client.autoscientist.list_models().models
    for m in models:
        print(f"  {m.id:<36} {getattr(m, 'display_name', ''):<28} "
              f"size={getattr(m, 'model_size', '?'):<6} "
              f"methods={getattr(m, 'methods', '?')} "
              f"types={getattr(m, 'training_types', '?')}")
    return models


def pick_base(models):
    for want in BASE_PREFERENCE:
        for m in models:
            haystack = f"{m.id} {getattr(m, 'display_name', '')}".lower()
            if want in haystack.replace("_", ".").replace(" ", ""):
                return m
    for m in models:
        if "4b" in f"{m.id}{getattr(m, 'display_name', '')}".lower():
            return m
    return models[0]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", choices=["1", "2"])
    ap.add_argument("--dataset-id", help="override the id stored by gen_dataset.py")
    ap.add_argument("--base", help="override the base model id")
    ap.add_argument("--iterations", type=int, default=3)
    ap.add_argument("--target-win-rate", type=float, default=0.9)
    ap.add_argument("--go", action="store_true")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--status")
    args = ap.parse_args()

    client = Adaption()

    if args.list:
        list_models(client)
        return

    if args.status:
        run = client.autoscientist.get(args.status)
        for f in ("id", "status", "best_win_rate", "download_available",
                  "current_iteration", "error"):
            print(f"  {f}: {getattr(run, f, None)}")
        return

    if not args.model:
        ap.error("--model is required unless you pass --list or --status")

    tag = "intake" if args.model == "1" else "labplan"

    dataset_id = args.dataset_id
    if not dataset_id:
        ids_file = OUT / f"{tag}_ids.json"
        if not ids_file.exists():
            sys.exit(f"No dataset id. Run gen_dataset.py --model {args.model} --go first, "
                     f"or pass --dataset-id.")
        dataset_id = json.loads(ids_file.read_text())["train_id"]

    base = args.base
    if not base:
        print("Trainable base models:")
        base = pick_base(list_models(client)).id
    print(f"\nChosen base model: {base}")

    config = dict(
        dataset_id=dataset_id,
        model=base,
        training_method="instruction",
        max_iterations=args.iterations,
        target_win_rate=args.target_win_rate,
        augmentation_general_rows=0,
        # Invented datasets come back as CSV with these two columns. Confirmed
        # against the 50-row pilot, not guessed.
        column_mapping={"prompt": "enhanced_prompt", "completion": "enhanced_completion"},
    )
    print("\nRun config:")
    print(json.dumps(config, indent=2))

    if not args.go:
        print("\nDry run. Re-run with --go to launch.")
        return

    run = client.autoscientist.create(**config)
    print(f"\nLAUNCHED. run id: {run.id}")

    runs_file = OUT / "runs.json"
    runs = json.loads(runs_file.read_text()) if runs_file.exists() else {}
    runs[tag] = {"run_id": run.id, "base": base, "dataset_id": dataset_id}
    runs_file.write_text(json.dumps(runs, indent=2))
    print(f"Saved to {runs_file}")
    print(f"\nCheck with: python scripts/launch_training.py --status {run.id}")


if __name__ == "__main__":
    main()
