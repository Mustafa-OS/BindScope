"""Fallback row generator: build a training set through Adaption's Responses API.

Adaptive Data's batch generation is the right tool and we use it first. But on a
hackathon evening its queue can stall - we watched 1,500-row jobs sit `running` for
two hours while 100-row jobs finished in three minutes. This generates the same rows
through Adaption's hosted inference instead, in parallel, then uploads the result as
a dataset so AutoScientist can train on it exactly the same way.

Still Adaption end to end: their models generate, their platform stores, their
AutoScientist trains.

    python scripts/gen_rows_direct.py --model 1 --rows 60 --workers 12
    python scripts/gen_rows_direct.py --model 1 --rows 1600 --workers 24 --upload
"""

from __future__ import annotations

import argparse
import csv
import json
import random
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from adaption import Adaption
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
sys.path.insert(0, str(ROOT / "scripts"))

import prompts  # noqa: E402

OUT = ROOT / "data" / "generated"
OUT.mkdir(parents=True, exist_ok=True)

GEN_MODEL = "deepseek-v4-flash"

# Variety is the whole value of a generated set, so we steer it explicitly rather
# than hoping the model wanders. These are real, benign, well-characterised analytes.
ANALYTES = [
    "C-reactive protein", "cardiac troponin I", "cardiac troponin T", "interleukin-6",
    "procalcitonin", "prostate-specific antigen", "D-dimer", "NT-proBNP", "myoglobin",
    "ferritin", "cystatin C", "neutrophil gelatinase-associated lipocalin",
    "calprotectin", "lactoferrin", "alpha-fetoprotein", "carcinoembryonic antigen",
    "beta-2 microglobulin", "haptoglobin", "transferrin", "thyroglobulin",
    "insulin", "C-peptide", "adiponectin", "leptin", "tumour necrosis factor alpha",
    "interleukin-8", "interleukin-10", "interleukin-1 beta", "serum amyloid A",
    "fibrinogen", "von Willebrand factor", "albumin", "retinol-binding protein 4",
    "pepsinogen I", "chromogranin A", "osteopontin", "galectin-3", "ST2",
    "growth differentiation factor 15", "soluble CD14", "presepsin", "MMP-9",
    "S100B", "neuron-specific enolase", "glial fibrillary acidic protein",
    "surfactant protein D", "club cell protein 16", "KIM-1", "uromodulin",
    "beta-hCG", "thyroid-stimulating hormone", "parathyroid hormone", "prolactin",
]
MATRICES = ["human serum", "human plasma", "whole blood", "human saliva", "urine",
            "faecal extract", "sweat", "cerebrospinal fluid", "nasal swab eluate"]
MODALITIES = ["nanobody", "nanobody", "nanobody", "mini_protein", "peptide"]
ASSAYS = ["sandwich ELISA", "bio-layer interferometry", "surface plasmon resonance",
          "competitive ELISA"]
READING_LEVELS = ["lay", "undergraduate", "practitioner", "expert"]

_lock = threading.Lock()


def brief_instruction(seed: int) -> str:
    rng = random.Random(seed)
    return (
        f"Write one training row. The target is {rng.choice(ANALYTES)} measured in "
        f"{rng.choice(MATRICES)}. Prefer modality {rng.choice(MODALITIES)} and "
        f"validation assay {rng.choice(ASSAYS)} unless the target makes that absurd. "
        f"Write the brief at a {rng.choice(READING_LEVELS)} reading level. "
        f"Return exactly two blocks and nothing else:\n"
        f"<<<BRIEF>>>\nthe markdown brief\n<<<SPEC>>>\nthe JSON job spec\n"
    )


def plan_instruction(seed: int) -> str:
    rng = random.Random(seed + 9000)
    return (
        f"Write one training row. The campaign targets {rng.choice(ANALYTES)} in "
        f"{rng.choice(MATRICES)}, modality {rng.choice(MODALITIES)}, validation assay "
        f"{rng.choice(ASSAYS)}. Invent a plausible selected candidate. "
        f"Return exactly two blocks and nothing else:\n"
        f"<<<INPUT>>>\nthe JSON input object\n<<<PLAN>>>\nthe JSON lab plan\n"
    )


def split_blocks(text: str, first: str, second: str) -> tuple[str, str] | None:
    if first not in text or second not in text:
        return None
    head = text.split(first, 1)[1]
    a, b = head.split(second, 1)
    return a.strip(), b.strip()


def clean_json(text: str) -> str | None:
    text = text.strip()
    if text.startswith("```"):
        text = text.split("```", 2)[1]
        if text.startswith("json"):
            text = text[4:]
    text = text.strip()
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        return None
    candidate = text[start:end + 1]
    try:
        json.loads(candidate)
    except json.JSONDecodeError:
        return None
    return candidate


def batch_instruction(model_num: str, seed: int, per_call: int) -> str:
    """Ask for several independent rows in one response.

    Adaption's inference was congested and a single request was taking well over
    a minute whatever the concurrency, so the throughput lever is rows per call,
    not calls per second. Each row is still independent and separately parsed;
    a malformed one is dropped without costing the others.
    """
    rng = random.Random(seed)
    lines = []
    for i in range(per_call):
        sub = rng.randrange(10 ** 9)
        body = (brief_instruction(sub) if model_num == "1" else plan_instruction(sub))
        body = body.split("Return exactly two blocks")[0].strip()
        lines.append(f"ROW {i + 1}: {body}")
    tags = ("<<<BRIEF>>>", "<<<SPEC>>>") if model_num == "1" else ("<<<INPUT>>>", "<<<PLAN>>>")
    return (
        f"Write {per_call} independent training rows.\n\n"
        + "\n\n".join(lines)
        + f"\n\nFor EACH row output exactly:\n<<<ROW>>>\n{tags[0]}\n...\n{tags[1]}\n...\n"
        f"\nNothing else between or after rows."
    )


def parse_batch(text: str, model_num: str) -> list[dict]:
    tags = ("<<<BRIEF>>>", "<<<SPEC>>>") if model_num == "1" else ("<<<INPUT>>>", "<<<PLAN>>>")
    out = []
    for chunk in text.split("<<<ROW>>>"):
        parts = split_blocks(chunk, *tags)
        if not parts:
            continue
        prompt_part, completion_part = parts
        completion = clean_json(completion_part)
        if not completion:
            continue
        if model_num == "2":
            prompt_part = clean_json(prompt_part) or prompt_part
        if len(prompt_part) < 80:
            continue
        out.append({"enhanced_prompt": prompt_part,
                    "enhanced_completion": completion})
    return out


def many_rows(client, model_num: str, seed: int, rules: str, per_call: int):
    for attempt in range(3):
        try:
            resp = client.responses.create(
                model=GEN_MODEL if attempt < 2 else "gemma-4-31b-it",
                instructions=rules,
                input=batch_instruction(model_num, seed, per_call),
            )
            return parse_batch(resp.output_text, model_num)
        except Exception:  # noqa: BLE001
            time.sleep(1.5 * (attempt + 1))
    return []


def one_row(client, model_num: str, seed: int, rules: str):
    tags = ("<<<BRIEF>>>", "<<<SPEC>>>") if model_num == "1" else ("<<<INPUT>>>", "<<<PLAN>>>")
    instruction = brief_instruction(seed) if model_num == "1" else plan_instruction(seed)
    resp = None
    for attempt in range(3):
        try:
            resp = client.responses.create(
                model=GEN_MODEL if attempt < 2 else "gemma-4-31b-it",
                instructions=rules,
                input=instruction,
            )
            break
        except Exception:  # noqa: BLE001
            time.sleep(1.5 * (attempt + 1))
    if resp is None:
        return None
    parts = split_blocks(resp.output_text, *tags)
    if not parts:
        return None
    prompt_part, completion_part = parts
    completion = clean_json(completion_part)
    if not completion:
        return None
    if model_num == "2":
        prompt_part = clean_json(prompt_part) or prompt_part
    if len(prompt_part) < 80:
        return None
    return {"enhanced_prompt": prompt_part, "enhanced_completion": completion}


def generate(model_num: str, rows: int, workers: int,
             seed_base: int = 0, per_call: int = 4) -> list[dict]:
    client = Adaption()
    rules = prompts.model1_prompt() if model_num == "1" else prompts.model2_prompt()
    out: list[dict] = []
    started = time.time()
    attempts = 0

    calls = max(1, rows // max(per_call, 1) * 2)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(many_rows, client, model_num, s, rules, per_call): s
                   for s in range(seed_base, seed_base + calls)}
        for fut in as_completed(futures):
            attempts += 1
            got = fut.result()
            if got:
                with _lock:
                    out.extend(got)
                    n = len(out)
                if n % 25 < len(got) or n >= rows:
                    rate = n / max(time.time() - started, 1)
                    print(f"  {n}/{rows} rows  {rate:.1f}/s  "
                          f"({n / max(attempts,1):.1f} rows per call)")
            if len(out) >= rows:
                break
        pool.shutdown(wait=False, cancel_futures=True)
    return out[:rows]


def write_csv(rows: list[dict], path: Path) -> Path:
    with path.open("w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["enhanced_prompt", "enhanced_completion"])
        w.writeheader()
        w.writerows(rows)
    return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", choices=["1", "2"], required=True)
    ap.add_argument("--rows", type=int, default=60)
    ap.add_argument("--workers", type=int, default=12)
    ap.add_argument("--per-call", type=int, default=4)
    ap.add_argument("--upload", action="store_true")
    ap.add_argument("--name")
    args = ap.parse_args()

    tag = "intake" if args.model == "1" else "labplan"
    started = time.time()
    rows = generate(args.model, args.rows, args.workers,
                    seed_base=int(time.time()) % 100000,
                    per_call=args.per_call)
    elapsed = time.time() - started
    print(f"\n{len(rows)} rows in {elapsed:.0f}s "
          f"({len(rows) / max(elapsed, 1) * 60:.0f}/min)")

    path = OUT / f"{tag}-direct.csv"
    existing = []
    if path.exists():
        with path.open() as fh:
            existing = [r for r in csv.DictReader(fh)
                        if r.get("enhanced_prompt") and r.get("enhanced_completion")]
        print(f"topping up {len(existing)} existing rows")
    seen = {r["enhanced_completion"] for r in existing}
    merged = existing + [r for r in rows if r["enhanced_completion"] not in seen]
    write_csv(merged, path)
    print(f"written to {path} ({len(merged)} rows total)")
    rows = merged

    valid = sum(1 for r in rows if clean_json(r["enhanced_completion"]))
    print(f"completions that parse: {valid}/{len(rows)}")

    if args.upload and rows:
        client = Adaption()
        name = args.name or f"{tag}-direct"
        print(f"\nuploading as {name} ...")
        ds = client.datasets.upload_file(
            str(path),
            name=name,
            processing_mode="raw",
            column_mapping={"prompt": "enhanced_prompt",
                            "completion": "enhanced_completion"},
        )
        print("dataset:", getattr(ds, "id", None) or getattr(ds, "dataset_id", None))


if __name__ == "__main__":
    main()
