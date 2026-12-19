"""Wait for the example jobs, download their results, and summarise what came back.

Run:  python scripts/collect_examples.py [jobName ...]

With no arguments it waits for the two jobs run_examples.py submits.
Safe to leave running in the background.
"""

import sys
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

from tamarind import Tamarind, TamarindError  # noqa: E402

OUT = ROOT / "data" / "runs"
DEFAULT_JOBS = ["crp-nanobody-design-1", "crp-boltz-structure-1"]


def summarise(zip_path: Path) -> None:
    with zipfile.ZipFile(zip_path) as z:
        names = z.namelist()
        print(f"    {len(names)} files")
        for n in sorted(names)[:15]:
            print(f"      {n}")
        for candidate in ("metrics-best.csv", "metrics.csv"):
            if candidate in names:
                text = z.read(candidate).decode(errors="replace")
                head = text.splitlines()[:4]
                print(f"    --- {candidate} ---")
                for line in head:
                    print(f"      {line[:200]}")
                break


def main() -> int:
    jobs = sys.argv[1:] or DEFAULT_JOBS
    client = Tamarind()
    OUT.mkdir(parents=True, exist_ok=True)

    pending = set(jobs)
    started = time.time()
    seen: dict[str, str] = {}

    while pending:
        for name in sorted(pending):
            row = client.job_row(name)
            state = (row or {}).get("JobStatus", "missing")
            if seen.get(name) != state:
                print(f"[{time.time() - started:6.0f}s] {name}: {state}", flush=True)
                seen[name] = state
            low = str(state).lower()
            if low in client.DONE:
                print(f"  {name} complete. Created {row.get('Created')} "
                      f"Started {row.get('Started')}", flush=True)
                try:
                    path = client.download_results(name, str(OUT / f"{name}.zip"))
                    print(f"    downloaded {path}", flush=True)
                    summarise(Path(path))
                except (TamarindError, Exception) as e:  # noqa: BLE001
                    print(f"    download failed: {type(e).__name__}: {e}", flush=True)
                pending.discard(name)
            elif low in client.FAILED:
                print(f"  {name} ended as {state}", flush=True)
                pending.discard(name)
        if pending:
            time.sleep(30)

    print(f"\nAll done after {time.time() - started:.0f}s of watching.", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
