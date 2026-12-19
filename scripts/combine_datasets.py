"""Build one training set out of several smaller generated ones.

Adaption's 1,500-row generations stalled on our account on 14 Nov - three of them sat
`running` with no update for nearly two hours, while 50- and 100-row jobs finished in
minutes. Generating several small datasets in parallel and merging them is the way
round that, and it is faster anyway because the jobs run concurrently.

    python scripts/combine_datasets.py --probe 500            # one sized probe
    python scripts/combine_datasets.py --model 1 --shards 3 --rows 500 --go
    python scripts/combine_datasets.py --combine <id> <id> <id> --name intake-merged
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from adaption import Adaption
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
sys.path.insert(0, str(ROOT / "scripts"))

import prompts  # noqa: E402
from gen_dataset import SUBDOMAINS  # noqa: E402

OUT = ROOT / "data" / "generated"
OUT.mkdir(parents=True, exist_ok=True)

DONE = {"succeeded", "completed", "ready", "done"}
DEAD = {"failed", "errored", "cancelled", "canceled"}


def stamp() -> str:
    return time.strftime("%H:%M:%S")


def launch_shards(client, model: str, shards: int, rows: int, tag: str) -> list[str]:
    prompt = prompts.model1_prompt() if model == "1" else prompts.model2_prompt()
    subs = SUBDOMAINS[model]
    ids = []
    for i in range(1, shards + 1):
        ds = client.datasets.invent(
            dataset_prompt=prompt,
            rows=rows,
            name=f"{tag}-shard{i}",
            training_type="instruction_dataset",
            subdomains=subs,
            estimate=False,
        )
        print(f"[{stamp()}] shard {i}: {ds.id} ({rows} rows)")
        ids.append(ds.id)
    (OUT / f"{tag}_shards.json").write_text(json.dumps(ids, indent=2))
    return ids


def wait_all(client, ids: list[str], timeout: int = 5400) -> dict[str, str]:
    started = time.time()
    final: dict[str, str] = {}
    pending = list(ids)
    while pending and time.time() - started < timeout:
        for did in list(pending):
            status = str(client.datasets.get(did).model_dump()["status"]).lower()
            if status in DONE or status in DEAD:
                final[did] = status
                pending.remove(did)
                print(f"[{stamp()}] {did[:8]} {status}")
        if pending:
            time.sleep(30)
    for did in pending:
        final[did] = "timeout"
    return final


def combine(client, ids: list[str], name: str):
    """Merge several datasets into one. Validates first - it costs nothing."""
    try:
        check = client.datasets.combine.validate(dataset_ids=ids)
        print("validate:", getattr(check, "model_dump", lambda: check)())
    except Exception as exc:  # noqa: BLE001
        print(f"validate unavailable ({type(exc).__name__}: {exc}); continuing")
    merged = client.datasets.combine.create(dataset_ids=ids, name=name)
    print("merged dataset:", getattr(merged, "id", None) or
          getattr(merged, "dataset_id", None))
    return merged


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", choices=["1", "2"])
    ap.add_argument("--shards", type=int, default=3)
    ap.add_argument("--rows", type=int, default=500)
    ap.add_argument("--tag")
    ap.add_argument("--go", action="store_true")
    ap.add_argument("--combine", nargs="+")
    ap.add_argument("--name", default="merged")
    args = ap.parse_args()

    client = Adaption()

    if args.combine:
        combine(client, args.combine, args.name)
        return

    if not args.model:
        ap.error("--model is required unless you pass --combine")

    tag = args.tag or ("intake" if args.model == "1" else "labplan") + "-sharded"
    total = args.shards * args.rows
    print(f"{args.shards} shards of {args.rows} rows = {total} rows, "
          f"about {total / 10:.0f} credits")
    if not args.go:
        print("Dry run. Re-run with --go.")
        return

    ids = launch_shards(client, args.model, args.shards, args.rows, tag)
    results = wait_all(client, ids)
    good = [d for d, s in results.items() if s in DONE]
    print(f"\n{len(good)}/{len(ids)} shards succeeded")
    if len(good) >= 2:
        combine(client, good, f"{tag}-merged")
    else:
        print("not enough shards to merge")


if __name__ == "__main__":
    main()
