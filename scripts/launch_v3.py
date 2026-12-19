"""Wait for the clean dataset to finish processing, then launch the retrain.

Adaption's upload goes through several states before a dataset can be trained
on, and the launch returns 422 if you ask too early. The first two attempts
failed exactly that way, so this waits properly and then launches once.

    python scripts/launch_v3.py                    # wait and launch
    python scripts/launch_v3.py --dataset <id>     # a specific dataset
    python scripts/launch_v3.py --status           # just report
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
sys.path.insert(0, str(ROOT / "scripts"))

from adaption import Adaption  # noqa: E402

# The dataset the cleaned 1,010 rows were actually uploaded to.
DEFAULT_DATASET = "04e10768"
READY = {"succeeded", "ready", "completed", "prepared"}
DEAD = {"failed", "error", "cancelled", "canceled"}
REGISTRY = ROOT / "data" / "generated" / "runs_v3.json"


def stamp() -> str:
    return datetime.now().strftime("%H:%M:%S")


def resolve(client, prefix: str) -> str | None:
    """Full dataset id from a prefix, newest first."""
    if len(prefix) > 12:
        return prefix
    try:
        listing = client.datasets.list()
        rows = getattr(listing, "datasets", listing)
    except Exception as exc:  # noqa: BLE001
        print(f"  could not list datasets: {exc}")
        return None
    for d in rows:
        did = str(getattr(d, "dataset_id", ""))
        if did.startswith(prefix):
            return did
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dataset", default=DEFAULT_DATASET)
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--upload", action="store_true",
                    help="upload the CSV first, in one call")
    ap.add_argument("--max-wait-min", type=float, default=45.0)
    args = ap.parse_args()

    client = Adaption()

    if args.upload:
        # One call does initiate -> PUT -> complete -> column mapping. Doing
        # those by hand left three datasets stuck in awaiting_column_selection
        # and pending, which is what cost the first hour.
        csv_path = ROOT / "data" / "generated" / "labplan-v3-train.csv"
        print(f"[{stamp()}] uploading {csv_path.name}", flush=True)
        up = client.datasets.upload_file(
            str(csv_path),
            name="labplan-v3-train",
            processing_mode="raw",
            column_mapping={"prompt": "enhanced_prompt",
                            "completion": "enhanced_completion"},
        )
        d = up.model_dump()
        dataset_id = d.get("dataset_id") or d.get("id")
        print(f"[{stamp()}] uploaded -> {dataset_id}", flush=True)
    else:
        dataset_id = resolve(client, args.dataset)
    if not dataset_id:
        sys.exit(f"no dataset matching {args.dataset!r}")

    if args.status:
        d = client.datasets.get(dataset_id)
        print(f"  {dataset_id}  {getattr(d, 'status', '?')}  "
              f"{getattr(d, 'name', '')}")
        return 0

    print(f"[{stamp()}] waiting on dataset {dataset_id}", flush=True)
    deadline = time.time() + args.max_wait_min * 60
    last = None
    while time.time() < deadline:
        try:
            status = str(getattr(client.datasets.get(dataset_id), "status", "?")).lower()
        except Exception as exc:  # noqa: BLE001
            print(f"[{stamp()}] poll failed: {type(exc).__name__}", flush=True)
            time.sleep(20)
            continue
        if status != last:
            print(f"[{stamp()}] dataset {status}", flush=True)
            last = status
        if status in READY:
            break
        if status in DEAD:
            sys.exit(f"[{stamp()}] dataset {status} - cannot train on it")
        time.sleep(20)
    else:
        sys.exit(f"[{stamp()}] dataset still {last} after "
                 f"{args.max_wait_min} min - giving up")

    print(f"[{stamp()}] launching the run", flush=True)
    run = client.autoscientist.create(
        dataset_id=dataset_id,
        model="Qwen/Qwen3.5-4B",
        training_method="instruction",
        data_format="instruction",
        column_mapping={"prompt": "enhanced_prompt",
                        "completion": "enhanced_completion"},
        # The first run trained one epoch regardless of dataset size. 1,010 rows
        # is small, so it needs more than one pass over them.
        hyperparams={"n_epochs": 3},
        # Augmentation is off deliberately: it produced 94% unrelated rows last
        # time and both runs that used it had to be cancelled.
        augmentation_domain_rows=0,
        augmentation_general_rows=0,
        max_iterations=3,
        target_win_rate=0.75,
    )
    rid = getattr(run, "run_id", None) or getattr(run, "id", None)
    print(f"[{stamp()}] LAUNCHED {rid}  status={getattr(run, 'status', '?')}",
          flush=True)
    REGISTRY.write_text(json.dumps({"labplan": {
        "run_id": rid, "dataset_id": dataset_id, "base": "Qwen/Qwen3.5-4B",
        "source": "labplan-v3-train, 1010 clean rows, 3 epochs, no augmentation",
    }}, indent=2))
    print(f"[{stamp()}] registered in {REGISTRY}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
