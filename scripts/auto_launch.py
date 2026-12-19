"""Watch the generating datasets and launch AutoScientist the moment each is ready.

Run it in the background:
    nohup python -u scripts/auto_launch.py > data/generated/auto_launch.log 2>&1 &

It launches one training run per model, records the run ids, then keeps reporting
status until both runs finish.
"""

import json
import time
from pathlib import Path

from adaption import Adaption
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
OUT = ROOT / "data" / "generated"
RUNS = OUT / "runs.json"

BASE = "Qwen/Qwen3.5-4B"
# labplan v1 is deliberately abandoned: only 41% of its rows parsed.
WATCH = {"intake-v1-train": "1", "labplan-v2-train": "2"}
COLUMN_MAPPING = {"prompt": "enhanced_prompt", "completion": "enhanced_completion"}

DONE = {"succeeded", "completed", "ready", "done"}
DEAD = {"failed", "errored", "cancelled", "canceled"}


def stamp():
    return time.strftime("%H:%M:%S")


def load_runs():
    return json.loads(RUNS.read_text()) if RUNS.exists() else {}


def save_runs(runs):
    RUNS.write_text(json.dumps(runs, indent=2))


def newest_by_name(client):
    """Latest dataset for each watched name, so a duplicate run does not confuse us."""
    best = {}
    for d in client.datasets.list():
        m = d.model_dump()
        name = m.get("name")
        if name not in WATCH:
            continue
        prev = best.get(name)
        if prev is None or str(m.get("created_at")) > str(prev.get("created_at")):
            best[name] = m
    return best


def launch(client, tag, dataset_id):
    print(f"[{stamp()}] launching {tag} on {dataset_id}")
    run = client.autoscientist.create(
        dataset_id=dataset_id,
        model=BASE,
        training_method="instruction",
        max_iterations=3,
        target_win_rate=0.9,
        augmentation_general_rows=0,
        column_mapping=COLUMN_MAPPING,
    )
    print(f"[{stamp()}] LAUNCHED {tag}: run id {run.id}")
    return run.id


def main():
    client = Adaption()
    runs = load_runs()
    launched = {k: v for k, v in runs.items() if v.get("run_id")}
    print(f"[{stamp()}] watching {list(WATCH)}; already launched: {list(launched)}")

    while len(launched) < len(WATCH):
        try:
            best = newest_by_name(client)
        except Exception as exc:  # noqa: BLE001
            print(f"[{stamp()}] list failed: {exc}")
            time.sleep(60)
            continue

        for name, model_num in WATCH.items():
            tag = "intake" if model_num == "1" else "labplan"
            if tag in launched:
                continue
            row = best.get(name)
            if not row:
                continue
            status = str(row.get("status", "")).lower()
            if status in DONE:
                try:
                    run_id = launch(client, tag, row["dataset_id"])
                except Exception as exc:  # noqa: BLE001
                    print(f"[{stamp()}] launch FAILED for {tag}: {type(exc).__name__}: {exc}")
                    continue
                runs[tag] = {"run_id": run_id, "base": BASE,
                             "dataset_id": row["dataset_id"], "rows": row.get("row_count")}
                save_runs(runs)
                launched[tag] = runs[tag]
            elif status in DEAD:
                print(f"[{stamp()}] {name} ended as {status}: {row.get('error_data')}")
                launched[tag] = {"run_id": None, "failed": True}
            else:
                print(f"[{stamp()}] {name}: {status} rows={row.get('row_count')}")

        if len(launched) < len(WATCH):
            time.sleep(60)

    print(f"[{stamp()}] all launches done. Watching the runs.")
    while True:
        alive = False
        for tag, info in runs.items():
            if not info.get("run_id"):
                continue
            try:
                r = client.autoscientist.get(info["run_id"])
            except Exception as exc:  # noqa: BLE001
                print(f"[{stamp()}] {tag}: status check failed: {exc}")
                alive = True
                continue
            status = str(getattr(r, "status", "")).lower()
            print(f"[{stamp()}] {tag}: {status} "
                  f"win_rate={getattr(r, 'best_win_rate', None)} "
                  f"iter={getattr(r, 'current_iteration', None)} "
                  f"downloadable={getattr(r, 'download_available', None)}")
            if status not in DONE and status not in DEAD:
                alive = True
        if not alive:
            print(f"[{stamp()}] both runs finished.")
            return
        time.sleep(300)


if __name__ == "__main__":
    main()
