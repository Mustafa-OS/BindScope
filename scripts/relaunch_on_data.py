"""Launch a second training run the moment a full-size dataset lands.

The first runs train on 100 audited rows expanded by Adaption's augmentation,
because the large generations were stuck in a congested queue. Augmented rows
are a thinner foundation than real ones, and the first win rates came back below
0.5, so a run on 1,500 real rows is worth having.

This watches for the large datasets and launches on the first good one per
model. Both runs are kept; take whichever scores higher.

    nohup python -u scripts/relaunch_on_data.py > data/generated/relaunch.log 2>&1 &
"""

import json
import sys
import time
from pathlib import Path

from adaption import Adaption
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
OUT = ROOT / "data" / "generated"
RUNS_V2 = OUT / "runs_v2.json"

BASE = "Qwen/Qwen3.5-4B"
COLUMN_MAPPING = {"prompt": "enhanced_prompt", "completion": "enhanced_completion"}
MIN_ROWS = 1000

# Preference order per model. labplan v1 is excluded on purpose: 41% of its rows
# did not parse and we rejected that dataset.
WANTED = {
    "intake": ["intake-v2a-train", "intake-v1-train"],
    "labplan": ["labplan-v2-train"],
}


def stamp():
    return time.strftime("%H:%M:%S")


def pick(client, names):
    """The newest succeeded dataset matching any name, in preference order."""
    rows = [d.model_dump() for d in client.datasets.list()]
    for name in names:
        matches = [m for m in rows
                   if m["name"] == name
                   and str(m["status"]).lower() == "succeeded"
                   and (m.get("row_count") or 0) >= MIN_ROWS]
        if matches:
            return max(matches, key=lambda m: str(m["created_at"]))
    return None


def launch(client, tag, dataset):
    print(f"[{stamp()}] {tag}: launching on {dataset['name']} "
          f"({dataset['row_count']} real rows, no augmentation)")
    run = client.autoscientist.create(
        dataset_id=dataset["dataset_id"],
        model=BASE,
        training_method="instruction",
        max_iterations=3,
        target_win_rate=0.9,
        augmentation_general_rows=0,
        column_mapping=COLUMN_MAPPING,
        # Adaption derives n_epochs=1 whatever the dataset size. One pass cannot
        # teach an exact output schema, and the first runs came back below 0.5.
        # Three epochs on 1,500 real rows is the standard range for instruction
        # tuning at this scale.
        hyperparams={"n_epochs": 3, "lora_r": 32, "lora_alpha": 64},
    )
    print(f"[{stamp()}] {tag}: LAUNCHED {run.id}")
    return {"run_id": run.id, "base": BASE,
            "dataset_id": dataset["dataset_id"],
            "source": f"{dataset['name']}, {dataset['row_count']} real rows"}


def main():
    client = Adaption()
    done = json.loads(RUNS_V2.read_text()) if RUNS_V2.exists() else {}
    print(f"[{stamp()}] waiting for datasets of {MIN_ROWS}+ rows; "
          f"already launched: {list(done)}")

    while len(done) < len(WANTED):
        for tag, names in WANTED.items():
            if tag in done:
                continue
            try:
                dataset = pick(client, names)
            except Exception as exc:  # noqa: BLE001
                print(f"[{stamp()}] list failed: {exc}")
                continue
            if not dataset:
                continue
            try:
                done[tag] = launch(client, tag, dataset)
                RUNS_V2.write_text(json.dumps(done, indent=2))
            except Exception as exc:  # noqa: BLE001
                print(f"[{stamp()}] {tag}: launch failed "
                      f"({type(exc).__name__}: {exc}); will retry")
        if len(done) < len(WANTED):
            time.sleep(120)

    print(f"[{stamp()}] both second runs launched. Compare with:")
    print("  python scripts/compare_runs.py")


if __name__ == "__main__":
    main()
