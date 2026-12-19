"""Generate a training dataset on Adaption with datasets.invent.

Always estimates first. Nothing is spent unless you pass --go.

    python scripts/gen_dataset.py --model 1                 # estimate only
    python scripts/gen_dataset.py --model 1 --go            # generate train + test
    python scripts/gen_dataset.py --model 1 --rows 50 --go  # pilot
"""

import argparse
import json
import sys
import time
from pathlib import Path

from adaption import Adaption
from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prompts  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

OUT = ROOT / "data" / "generated"
OUT.mkdir(parents=True, exist_ok=True)


def show(obj, label):
    print(f"\n--- {label} ---")
    for field in ("id", "dataset_id", "status", "rows", "row_count",
                  "estimated_credits", "credits", "estimated_duration",
                  "duration", "name", "error", "error_data"):
        value = getattr(obj, field, None)
        if value is not None:
            print(f"  {field}: {value}")
    print()


def dataset_id_of(obj):
    """The invent response uses .id; the list/get responses use .dataset_id."""
    return getattr(obj, "id", None) or getattr(obj, "dataset_id", None)


# Explicit taxonomy. Without it, Adaption tries to infer the domain from the prompt
# and rejects the request with a 400 when it cannot.
SUBDOMAINS = {
    "1": ["science.biology", "science.biomedical_engineering", "science.genetics_genomics"],
    "2": ["science.biology", "science.biomedical_engineering", "science.scientific_method"],
}


def invent(client, prompt, rows, name, estimate, subdomains):
    return client.datasets.invent(
        dataset_prompt=prompt,
        rows=rows,
        name=name,
        training_type="instruction_dataset",
        subdomains=subdomains,
        estimate=estimate,
    )


def wait(client, dataset_id, timeout=3600):
    """Poll until the dataset finishes. Returns the final dataset object."""
    started = time.time()
    last = None
    while time.time() - started < timeout:
        ds = client.datasets.get(dataset_id)
        status = str(getattr(ds, "status", "")).lower()
        if status != last:
            print(f"  [{int(time.time() - started):>5}s] {status}")
            last = status
        if status in ("succeeded", "completed", "ready", "done"):
            return ds
        if status in ("failed", "errored", "cancelled"):
            raise RuntimeError(f"dataset {dataset_id} ended as {status}: "
                               f"{getattr(ds, 'error', 'no error field')}")
        time.sleep(15)
    raise TimeoutError(f"dataset {dataset_id} still running after {timeout}s")


def download(client, dataset_id, path):
    """Best-effort download. Adaption's SDK has changed shape here, so try a few ways."""
    try:
        with client.datasets.with_streaming_response.download(dataset_id) as r:
            r.stream_to_file(str(path))
        print(f"  saved {path}")
        return
    except Exception as exc:  # noqa: BLE001
        print(f"  streaming download failed ({exc}); trying get_export_links")
    try:
        links = client.datasets.get_export_links(dataset_id)
        path.with_suffix(".links.json").write_text(json.dumps(links, default=str, indent=2))
        print(f"  export links written to {path.with_suffix('.links.json')}")
    except Exception as exc:  # noqa: BLE001
        print(f"  get_export_links failed too ({exc}). Download from the app instead.")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", choices=["1", "2"], required=True)
    ap.add_argument("--rows", type=int, default=1500)
    ap.add_argument("--test-rows", type=int, default=100)
    ap.add_argument("--go", action="store_true", help="actually spend credits")
    ap.add_argument("--suffix", default="", help="appended to the dataset names")
    args = ap.parse_args()

    prompt = prompts.model1_prompt() if args.model == "1" else prompts.model2_prompt()
    tag = ("intake" if args.model == "1" else "labplan") + args.suffix
    print(f"dataset_prompt is {len(prompt)} characters")

    client = Adaption()

    subs = SUBDOMAINS[args.model]
    est = invent(client, prompt, args.rows, f"{tag}-train", True, subs)
    show(est, f"ESTIMATE: {args.rows} training rows")
    if args.test_rows:
        est_t = invent(client, prompt, args.test_rows, f"{tag}-test", True, subs)
        show(est_t, f"ESTIMATE: {args.test_rows} test rows")

    if not args.go:
        print("Estimate only. Re-run with --go to generate.")
        return

    print(f"Generating {args.rows} training rows...")
    train = invent(client, prompt, args.rows, f"{tag}-train", False, subs)
    print(f"  dataset id: {train.id}")

    test = None
    if args.test_rows:
        print(f"Generating {args.test_rows} test rows...")
        test = invent(client, prompt, args.test_rows, f"{tag}-test", False, subs)
        print(f"  dataset id: {test.id}")

    ids = {"model": args.model, "train_id": train.id,
           "test_id": getattr(test, "id", None)}
    (OUT / f"{tag}_ids.json").write_text(json.dumps(ids, indent=2))
    print(f"\nIDs written to {OUT / f'{tag}_ids.json'} - keep these.")

    print("\nWaiting for the training set...")
    wait(client, train.id)
    download(client, train.id, OUT / f"{tag}_train.jsonl")

    if test is not None:
        print("\nWaiting for the test set...")
        wait(client, test.id)
        download(client, test.id, OUT / f"{tag}_test.jsonl")

    print("\nDone. Next: python scripts/launch_training.py --model " + args.model)


if __name__ == "__main__":
    main()
