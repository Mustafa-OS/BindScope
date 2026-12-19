"""Wait for the clean retrain to finish, download it, and put it into the app.

Written to run unattended overnight. It only swaps if the new adapter is
actually better than the one already installed - a run that finishes worse
than 0.5733 is left alone rather than quietly making the demo worse.

    python scripts/swap_adapter.py                 # wait, then swap
    python scripts/swap_adapter.py --min 0.60      # require at least 0.60
    python scripts/swap_adapter.py --dry-run

The previous adapter is kept as checkpoints/model2.previous so a bad swap can
be undone in one move.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
sys.path.insert(0, str(ROOT / "scripts"))

from adaption import Adaption  # noqa: E402

CHECKPOINTS = ROOT / "checkpoints"
REGISTRY = ROOT / "data" / "generated" / "runs_v3.json"
TERMINAL = {"succeeded", "failed", "cancelled", "canceled", "error"}
# What is installed right now, from the first clean-data run's predecessor.
CURRENT_WIN_RATE = 0.5733


def stamp() -> str:
    return datetime.now().strftime("%H:%M:%S")


def say(msg: str) -> None:
    print(f"[{stamp()}] {msg}", flush=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run-id")
    ap.add_argument("--min", type=float, default=CURRENT_WIN_RATE,
                    help="only swap if the new win rate beats this")
    ap.add_argument("--every", type=int, default=120)
    ap.add_argument("--max-hours", type=float, default=5.0)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    run_id = args.run_id
    if not run_id and REGISTRY.exists():
        run_id = json.loads(REGISTRY.read_text())["labplan"]["run_id"]
    if not run_id:
        sys.exit("no run id: pass --run-id or write data/generated/runs_v3.json")

    client = Adaption()
    deadline = time.time() + args.max_hours * 3600
    say(f"waiting on {run_id}")
    status, win = "", None
    last = None

    while time.time() < deadline:
        try:
            run = client.autoscientist.get(run_id)
            status = str(getattr(run, "status", "?")).lower()
            win = getattr(run, "best_win_rate", None)
        except Exception as exc:  # noqa: BLE001
            say(f"poll failed: {type(exc).__name__}")
            time.sleep(args.every)
            continue
        line = f"{status} win_rate={win}"
        if line != last:
            say(line)
            last = line
        if status in TERMINAL:
            break
        time.sleep(args.every)
    else:
        say("gave up waiting; the run is still going")
        return 3

    if status != "succeeded":
        say(f"run ended as {status} - nothing to swap")
        return 1
    if win is None or win <= args.min:
        say(f"win rate {win} does not beat the installed {args.min} - "
            f"leaving the current adapter in place")
        return 2

    say(f"win rate {win} beats {args.min}; downloading")
    if args.dry_run:
        say("dry run, stopping here")
        return 0

    # Keep the old one. A swap that turns out worse should be one move to undo.
    live = CHECKPOINTS / "model2"
    backup = CHECKPOINTS / "model2.previous"
    if live.exists():
        if backup.exists():
            shutil.rmtree(backup)
        shutil.move(str(live), str(backup))
        say(f"previous adapter kept at {backup}")

    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "download_model.py"), "--model", "2"],
        cwd=ROOT, capture_output=True, text=True, timeout=1800,
    )
    print(result.stdout[-1800:])
    if result.returncode != 0 or not (live / "adapter_config.json").exists():
        say("download failed - restoring the previous adapter")
        if live.exists():
            shutil.rmtree(live)
        if backup.exists():
            shutil.move(str(backup), str(live))
        print(result.stderr[-1200:])
        return 4

    say("adapter installed; restarting the backend")
    subprocess.run("kill $(lsof -ti tcp:8000) 2>/dev/null; sleep 2", shell=True)
    subprocess.Popen(
        ["python", "-m", "uvicorn", "backend.app:app",
         "--port", "8000", "--host", "127.0.0.1"],
        cwd=ROOT,
        stdout=(ROOT / "data" / "generated" / "backend.log").open("a"),
        stderr=subprocess.STDOUT,
    )
    time.sleep(8)
    say(f"done. the lab plan now runs on the {win} adapter, "
        f"trained on 1,010 clean proteins-only rows")
    return 0


if __name__ == "__main__":
    sys.exit(main())
