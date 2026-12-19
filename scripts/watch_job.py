"""Watch a Tamarind job and report how long it took.

Run:  python scripts/watch_job.py <jobName> [poll_seconds]

Use this to measure how long each tool actually takes, so the pipeline's
timing assumptions are based on measurement rather than guesswork.
"""

import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

from tamarind import Tamarind, TamarindError  # noqa: E402


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: python scripts/watch_job.py <jobName> [poll_seconds]")
        return 2
    name = sys.argv[1]
    poll = int(sys.argv[2]) if len(sys.argv) > 2 else 15

    client = Tamarind()
    start = time.time()
    last = None
    while True:
        row = client.job_row(name)
        if row is None:
            print(f"No job called {name!r} in the listing.")
            return 1
        state = row.get("JobStatus")
        if state != last:
            print(f"[{time.time() - start:6.0f}s] {state}")
            last = state
        if str(state).lower() in client.DONE:
            print(f"\nComplete after {time.time() - start:.0f}s of watching.")
            print(f"Created {row.get('Created')}  Started {row.get('Started')}")
            return 0
        if str(state).lower() in client.FAILED:
            print(f"\nEnded as {state}. Full row:\n{row}")
            return 1
        time.sleep(poll)


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        print("\nStopped watching. The job keeps running on Tamarind.")
        raise SystemExit(130)
    except TamarindError as e:
        print(f"Tamarind error: {e}")
        raise SystemExit(1)
