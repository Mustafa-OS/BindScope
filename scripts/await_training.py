"""Wait for an AutoScientist run to reach a terminal state, then exit.

Written to run detached overnight. It prints one line per check so the log is
readable afterwards, and exits 0 only when the run succeeded - so whatever
launched it can tell the difference between "ready to download" and "it died".

    python scripts/await_training.py 820d0aa7-...        # watch one run
    python scripts/await_training.py --registry labplan  # look the id up
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
sys.path.insert(0, str(ROOT / "scripts"))

from adaption import Adaption  # noqa: E402

TERMINAL = {"succeeded", "failed", "cancelled", "canceled", "error"}


def stamp() -> str:
    return datetime.now(timezone.utc).astimezone().strftime("%H:%M:%S")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("run_id", nargs="?")
    ap.add_argument("--registry", help="look the id up in data/generated/runs_v2.json")
    ap.add_argument("--every", type=int, default=300, help="seconds between checks")
    ap.add_argument("--max-hours", type=float, default=10.0)
    args = ap.parse_args()

    run_id = args.run_id
    if not run_id and args.registry:
        reg = json.loads((ROOT / "data" / "generated" / "runs_v2.json").read_text())
        run_id = (reg.get(args.registry) or {}).get("run_id")
    if not run_id:
        print("give a run id, or --registry labplan")
        return 2

    client = Adaption()
    deadline = time.time() + args.max_hours * 3600
    print(f"[{stamp()}] watching {run_id}, checking every {args.every}s", flush=True)

    last = None
    while time.time() < deadline:
        try:
            r = client.autoscientist.get(run_id)
            status = str(getattr(r, "status", "?")).lower()
            win = getattr(r, "best_win_rate", None)
        except Exception as exc:  # noqa: BLE001
            # A blip in their API is not a finished run. Note it and keep going.
            print(f"[{stamp()}] check failed: {type(exc).__name__}: {exc}", flush=True)
            time.sleep(args.every)
            continue

        line = f"[{stamp()}] {status:<10} win_rate={win}"
        if line[11:] != (last or ""):          # only print when something moved
            print(line, flush=True)
            last = line[11:]

        if status in TERMINAL:
            print(f"[{stamp()}] FINISHED: {status}, best win rate {win}", flush=True)
            if status == "succeeded":
                print(f"[{stamp()}] ready to download:  "
                      f"python scripts/download_model.py --all", flush=True)
                return 0
            return 1
        time.sleep(args.every)

    print(f"[{stamp()}] gave up after {args.max_hours}h - run still going", flush=True)
    return 3


if __name__ == "__main__":
    sys.exit(main())
