"""Diagnostic: is Tamarind reachable, is the key valid, can we submit a job?

Run:  python scripts/test_tamarind.py
Needs TAMARIND_API_KEY in the environment or in .env

It does three things, in order, and stops at the first failure:
  1. Confirms a key is present.
  2. GET /jobs            - proves authentication works. Costs no compute.
  3. POST /submit-job     - submits one tiny AlphaFold job with the MSA turned off.
                            This is the cheapest real job we can make.
"""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

try:
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")
except ImportError:
    pass

from tamarind import Tamarind, TamarindError  # noqa: E402

# A 46-residue peptide. Short on purpose: the job should finish quickly
# and use very little of the compute budget.
TEST_SEQUENCE = "KETAAAKFERQHMDSSTSAASSSNYCNQMMKSRNLTKDRCKPVNTF"


def main() -> int:
    print("1. Looking for the API key")
    key = os.environ.get("TAMARIND_API_KEY")
    if not key:
        print("   FAIL. TAMARIND_API_KEY is not set.")
        print("   Get the key from the Tamarind app at /app/results.")
        print("   Then: export TAMARIND_API_KEY=... (or put it in .env)")
        return 1
    print(f"   OK. Key found, {len(key)} characters, starts {key[:4]}...")

    client = Tamarind(key)

    print("2. GET /jobs - checking the key is accepted")
    try:
        jobs = client.list_jobs()
    except TamarindError as e:
        print(f"   FAIL. {e}")
        return 1
    except Exception as e:
        print(f"   FAIL. {type(e).__name__}: {e}")
        return 1
    count = len(jobs) if isinstance(jobs, list) else "unknown"
    print(f"   OK. Authentication works. Jobs visible: {count}")

    if "--auth-only" in sys.argv:
        print("Stopping before submission (--auth-only).")
        return 0

    print("3. POST /submit-job - submitting one small test job")
    job_name = "connectivity-test-1"
    try:
        ack = client.submit_job(
            job_name=job_name,
            tool="alphafold",
            settings={
                "sequence": TEST_SEQUENCE,
                "numModels": "1",
                "numRecycles": 1,
                "useMSA": False,
            },
        )
    except TamarindError as e:
        print(f"   FAIL. {e}")
        return 1
    print(f"   OK. Tamarind replied: {ack.strip()[:200]}")

    print()
    print("Tamarind is working.")
    print(f"Watch the job in the app, or run:  python scripts/test_tamarind.py --auth-only")
    print(f"Fetch results later with:  Tamarind().results('{job_name}')")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
