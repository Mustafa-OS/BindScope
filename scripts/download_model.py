"""Download a finished AutoScientist checkpoint and unpack it.

Sunday morning, this is the first thing to run.

    python scripts/download_model.py --all        # best succeeded run per role
    python scripts/download_model.py --model 1
    python scripts/download_model.py --run-id autoscientist_run_abc123 --into model1
"""

import argparse
import json
import sys
import tarfile
from pathlib import Path

from adaption import Adaption
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
OUT = ROOT / "data" / "generated"
CHECKPOINTS = ROOT / "checkpoints"
CHECKPOINTS.mkdir(exist_ok=True)


def _unpack(archive: Path, dest: Path) -> list:
    """Extract the checkpoint, whatever it is actually compressed with.

    Adaption names the download .tgz, but it ships Zstandard, not gzip. Python's
    tarfile only learned zstd in 3.14, so on anything earlier the obvious
    tarfile.open() raises ReadError on a download that is perfectly fine. Sniff
    the magic bytes rather than trusting the extension.
    """
    magic = archive.open("rb").read(4)
    if magic[:4] == b"\x28\xb5\x2f\xfd":        # zstd
        import io
        import zstandard
        print("  archive is zstd, decompressing")
        with archive.open("rb") as fh:
            raw = zstandard.ZstdDecompressor().stream_reader(fh)
            buf = io.BytesIO(raw.read())
        tar = tarfile.open(fileobj=buf, mode="r:")
    elif magic[:2] == b"\x1f\x8b":                # gzip
        tar = tarfile.open(archive, mode="r:gz")
    else:
        tar = tarfile.open(archive)                # let tarfile work it out

    with tar:
        members = [m for m in tar.getmembers() if m.isfile()]
        for m in members:
            # Flatten: the adapter files must sit directly in the folder for peft.
            m.name = Path(m.name).name
        tar.extractall(dest, members=members)
    return members


def fetch(client, run_id: str, into: str) -> Path | None:
    run = client.autoscientist.get(run_id)
    status = str(getattr(run, "status", "")).lower()
    win = getattr(run, "best_win_rate", None)
    print(f"\n{into}: run {run_id}")
    print(f"  status           {status}")
    print(f"  best_win_rate    {win}")
    print(f"  download_available {getattr(run, 'download_available', None)}")

    if status != "succeeded":
        print("  not finished - nothing to download yet")
        return None
    if not getattr(run, "download_available", False):
        print("  finished but no checkpoint is available")
        return None

    archive = OUT / f"{into}.tgz"
    print(f"  streaming to {archive}")
    with client.autoscientist.with_streaming_response.download(run_id) as r:
        r.stream_to_file(str(archive))

    dest = CHECKPOINTS / into
    dest.mkdir(parents=True, exist_ok=True)
    members = _unpack(archive, dest)
    print(f"  extracted {len(members)} files to {dest}")

    cfg = dest / "adapter_config.json"
    if cfg.exists():
        base = json.loads(cfg.read_text()).get("base_model_name_or_path")
        print(f"  base model       {base}")
    else:
        print("  WARNING: no adapter_config.json - check the archive layout")
    for f in sorted(p.name for p in dest.iterdir()):
        print(f"    {f}")
    return dest


REGISTRIES = (("1 epoch", "runs.json"),
              ("4 epochs", "runs_epochs.json"),
              ("full data", "runs_v2.json"),
              ("clean data", "runs_v3.json"))


def best_runs(client) -> dict:
    """The best succeeded run for each role, across every registry.

    Win rate is the whole point of the exercise, so ties go to the higher one
    rather than to whichever file was read last. A run that did not succeed is
    never a candidate, however good its interim score looked.
    """
    best: dict[str, dict] = {}
    for label, filename in REGISTRIES:
        path = OUT / filename
        if not path.exists():
            continue
        try:
            runs = json.loads(path.read_text())
        except Exception as exc:  # noqa: BLE001
            print(f"  skipping {filename}: {type(exc).__name__}: {exc}")
            continue
        for tag, info in runs.items():
            rid = (info or {}).get("run_id")
            if not rid:
                continue
            try:
                run = client.autoscientist.get(rid)
            except Exception as exc:  # noqa: BLE001
                print(f"  {tag} ({label}): could not read - {type(exc).__name__}")
                continue
            if str(getattr(run, "status", "")).lower() != "succeeded":
                continue
            win = getattr(run, "best_win_rate", None) or 0.0
            if tag not in best or win > best[tag]["win"]:
                best[tag] = {"run_id": rid, "win": win, "label": label}
    return best


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", choices=["1", "2"])
    ap.add_argument("--run-id")
    ap.add_argument("--into")
    ap.add_argument("--all", action="store_true")
    args = ap.parse_args()

    client = Adaption()

    if args.run_id:
        fetch(client, args.run_id, args.into or "model1")
        return

    # There are three registries, written by three rounds of training, and the
    # good run is not in the first one. Reading only runs.json downloads the
    # cancelled pilots instead of the full-data run - so look in all of them and
    # take the best SUCCEEDED run for each role.
    best = best_runs(client)
    if not best:
        sys.exit("No succeeded runs in any registry. Pass --run-id instead.")

    roles = list(best) if args.all else ["intake" if args.model == "1" else "labplan"]
    for tag in roles:
        pick = best.get(tag)
        if not pick:
            print(f"\n{tag}: no succeeded run yet")
            continue
        print(f"\n{tag}: best succeeded run is the {pick['label']} run "
              f"at win rate {pick['win']}")
        into = "model1" if tag == "intake" else "model2"
        fetch(client, pick["run_id"], into)

    print("\nNext: set BIOSENSOR_MODEL_BACKEND=local and restart the backend.")


if __name__ == "__main__":
    main()
