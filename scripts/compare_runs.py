"""Compare every training run and say which adapter to ship.

    python scripts/compare_runs.py
"""

import json
import sys
from pathlib import Path

from adaption import Adaption
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
OUT = ROOT / "data" / "generated"


def load(name):
    p = OUT / name
    return json.loads(p.read_text()) if p.exists() else {}


def main():
    client = Adaption()
    rows = []
    for label, runs in (("1 epoch", load("runs.json")),
                        ("4 epochs", load("runs_epochs.json")),
                        ("full data", load("runs_v2.json"))):
        for tag, info in runs.items():
            rid = info.get("run_id")
            if not rid:
                continue
            try:
                r = client.autoscientist.get(rid)
            except Exception as exc:  # noqa: BLE001
                rows.append((tag, label, "error", None, str(exc)[:40]))
                continue
            rows.append((tag, label, str(getattr(r, "status", "?")),
                         getattr(r, "best_win_rate", None),
                         info.get("source", "")[:46]))

    if not rows:
        print("no runs recorded yet")
        return 0

    print(f"{'model':<9}{'data':<11}{'status':<12}{'win rate':>9}  source")
    for tag, label, status, win, source in rows:
        w = f"{win:.4f}" if isinstance(win, (int, float)) else "-"
        print(f"{tag:<9}{label:<11}{status:<12}{w:>9}  {source}")

    finished = [r for r in rows if isinstance(r[3], (int, float))]
    print()
    for tag in {r[0] for r in rows}:
        best = max((r for r in finished if r[0] == tag),
                   key=lambda r: r[3], default=None)
        if best:
            verdict = "beats the base" if best[3] > 0.5 else "LOSES to the base"
            print(f"{tag}: best is the {best[1]} run at {best[3]:.4f} - {verdict}")
        else:
            print(f"{tag}: no finished run yet")
    return 0


if __name__ == "__main__":
    sys.exit(main())
