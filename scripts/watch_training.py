"""Report on the AutoScientist runs until they finish.

    nohup python -u scripts/watch_training.py > data/generated/training.log 2>&1 &
"""
import json, sys, time
from pathlib import Path
from adaption import Adaption
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
RUNS = ROOT / "data" / "generated" / "runs.json"
DONE = {"succeeded", "completed", "failed", "errored", "cancelled", "canceled"}


def main():
    client = Adaption()
    runs = json.loads(RUNS.read_text())
    while True:
        alive = False
        for tag, info in runs.items():
            rid = info.get("run_id")
            if not rid:
                continue
            try:
                r = client.autoscientist.get(rid)
            except Exception as exc:  # noqa: BLE001
                print(f"[{time.strftime('%H:%M:%S')}] {tag}: check failed {exc}")
                alive = True
                continue
            status = str(getattr(r, "status", "")).lower()
            print(f"[{time.strftime('%H:%M:%S')}] {tag:<8} {status:<12} "
                  f"win_rate={getattr(r, 'best_win_rate', None)} "
                  f"iter={getattr(r, 'current_iteration', None)} "
                  f"download={getattr(r, 'download_available', None)}")
            if status not in DONE:
                alive = True
        if not alive:
            print("both runs finished")
            return
        sys.stdout.flush()
        time.sleep(180)


if __name__ == "__main__":
    main()
