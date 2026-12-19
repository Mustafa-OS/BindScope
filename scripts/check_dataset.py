"""Check a lab-plan dataset CSV against docs/dataset-spec.md before uploading it.

Catches the things that actually went wrong in the first dataset: invented
binder formats, missing accessions, renamed stage fields, invented equipment,
safety_notes as a string, truncated JSON.

    python scripts/check_dataset.py data/generated/labplan-v3.csv
    python scripts/check_dataset.py labplan-v3.csv --max-report 40

Exit code 0 means every row passed and the file is safe to upload.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from collections import Counter
from pathlib import Path

csv.field_size_limit(sys.maxsize)

MODALITIES = {"nanobody", "mini_protein", "peptide"}

EQUIPMENT = {
    "computer", "incubator", "shaking incubator", "water bath", "microcentrifuge",
    "benchtop centrifuge", "spectrophotometer", "sonicator", "FPLC system",
    "SDS-PAGE rig", "plate reader", "plate washer", "BLI instrument",
    "SPR instrument",
}

STAGE_NAMES = [
    "Order synthetic gene",
    "Transform competent cells",
    "Express the protein",
    "Purify the protein",
    "Assay binding to the target",
    "Assay binding to each interferent",
    "Analyse the data",
]
STAGE_FIELDS = ["n", "name", "duration_hours", "wait_days", "equipment",
                "consumables", "checkpoint"]
TOP_FIELDS = ["design_id", "goal", "skill_level", "containment",
              "validation_assay", "total_working_days", "stages", "controls",
              "safety_notes"]

ACCESSION = re.compile(r"^([A-NR-Z][0-9][A-Z0-9]{3}[0-9]|[OPQ][0-9][A-Z0-9]{3}[0-9])$")


def check_input(raw: str) -> list[str]:
    bad = []
    try:
        d = json.loads(raw)
    except Exception as exc:  # noqa: BLE001
        return [f"prompt is not valid JSON ({exc})"]

    spec = d.get("job_spec")
    cand = d.get("candidate")
    if not isinstance(spec, dict):
        return ["no job_spec object"]
    if not isinstance(cand, dict):
        bad.append("no candidate object")

    target = spec.get("target") or {}
    acc = str(target.get("uniprot") or "").strip()
    if not acc or acc.lower() in {"null", "n/a", "na", "none"}:
        bad.append("target has no UniProt accession")
    elif not ACCESSION.match(acc.upper()):
        bad.append(f"target.uniprot {acc!r} is not a UniProt accession")
    # Proteins only - but "glycoprotein", "enzyme" and "receptor" are proteins.
    # What this has to catch is a small molecule wearing a protein label.
    ttype = str(target.get("type") or "").lower()
    NOT_PROTEIN = {"small molecule", "small_molecule", "smallmolecule", "metabolite",
                   "lipid", "nucleic acid", "dna", "rna", "aptamer", "polymer",
                   "ion", "drug", "hormone metabolite", "carbohydrate"}
    if ttype in NOT_PROTEIN:
        bad.append(f"target.type is {target.get('type')!r} - proteins only")
    elif ttype and "protein" not in ttype and ttype not in {
            "enzyme", "receptor", "antigen", "cytokine", "peptide hormone",
            "glycoprotein", "lipoprotein", "biomarker"}:
        bad.append(f"target.type {target.get('type')!r} is not clearly a protein")

    mod = str(spec.get("modality") or "")
    if mod not in MODALITIES:
        bad.append(f"modality {mod!r} is not one of {sorted(MODALITIES)}")
    if isinstance(cand, dict) and cand.get("modality") not in (None, mod):
        bad.append("candidate.modality does not match job_spec.modality")

    ints = spec.get("interferents")
    if not isinstance(ints, list) or not 2 <= len(ints) <= 3:
        bad.append("interferents must be a list of two or three")
    elif any(not (isinstance(i, dict) and i.get("name")) for i in ints):
        bad.append("every interferent needs a name")

    if isinstance(cand, dict):
        t = cand.get("target_iptm")
        if not isinstance(t, (int, float)) or not 0 <= t <= 1:
            bad.append(f"candidate.target_iptm {t!r} must be a number in 0..1")
    return bad


def check_output(raw: str, spec_json: str) -> list[str]:
    bad = []
    try:
        d = json.loads(raw)
    except Exception as exc:  # noqa: BLE001
        # The usual cause is a plan that ran long and got cut off mid-object.
        return [f"completion is not valid JSON ({exc}) - likely truncated"]

    missing = [f for f in TOP_FIELDS if f not in d]
    if missing:
        bad.append(f"missing top-level fields: {missing}")
    extra = [f for f in d if f not in TOP_FIELDS]
    if extra:
        bad.append(f"unexpected top-level fields: {extra}")

    if d.get("skill_level") not in {"undergraduate", "postgraduate", "experienced", None}:
        bad.append(f"skill_level {d.get('skill_level')!r} is not allowed")
    if d.get("containment") not in {"BSL-1", "BSL-2", None}:
        bad.append(f"containment {d.get('containment')!r} is not allowed")
    for field in ("controls", "safety_notes"):
        if field in d and not isinstance(d[field], list):
            bad.append(f"{field} must be a list, got {type(d[field]).__name__}")

    stages = d.get("stages")
    if not isinstance(stages, list) or len(stages) != 7:
        bad.append(f"expected 7 stages, got "
                   f"{len(stages) if isinstance(stages, list) else type(stages).__name__}")
        return bad

    for i, st in enumerate(stages):
        where = f"stage {i + 1}"
        if not isinstance(st, dict):
            bad.append(f"{where} is not an object")
            continue
        miss = [f for f in STAGE_FIELDS if f not in st]
        if miss:
            bad.append(f"{where} missing fields {miss}")
        wrong = [f for f in st if f not in STAGE_FIELDS]
        if wrong:
            bad.append(f"{where} has renamed/extra fields {wrong}")
        if st.get("name") != STAGE_NAMES[i]:
            bad.append(f"{where} name is {st.get('name')!r}, "
                       f"expected {STAGE_NAMES[i]!r}")
        if st.get("n") != i + 1:
            bad.append(f"{where} n is {st.get('n')!r}, expected {i + 1}")
        for field in ("equipment", "consumables"):
            value = st.get(field)
            if value is not None and not isinstance(value, list):
                # Iterating a string here would report every character as
                # invented equipment, which hides the real fault.
                bad.append(f"{where} {field} must be a list, "
                           f"got {type(value).__name__}")
        if isinstance(st.get("equipment"), list):
            for item in st["equipment"]:
                if item not in EQUIPMENT:
                    bad.append(f"{where} invented equipment {item!r}")
        cp = str(st.get("checkpoint") or "")
        if not cp:
            bad.append(f"{where} has no checkpoint")
        elif re.match(r"^(check|verify|confirm|ensure|make sure|run|perform)\b", cp,
                      re.I):
            bad.append(f"{where} checkpoint is an instruction, not an "
                       f"observation: {cp[:48]!r}")

    # Stage 6 has to name every interferent, or selectivity is not being tested.
    try:
        ints = [i["name"] for i in json.loads(spec_json)["job_spec"]["interferents"]]
    except Exception:  # noqa: BLE001
        ints = []
    if ints and isinstance(stages[5], dict):
        blob = json.dumps(stages[5], ensure_ascii=False).lower()
        absent = [n for n in ints if n.lower() not in blob]
        if absent:
            bad.append(f"stage 6 does not name interferent(s) {absent}")
    return bad


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("csv_path", type=Path)
    ap.add_argument("--max-report", type=int, default=25)
    args = ap.parse_args()

    if not args.csv_path.exists():
        sys.exit(f"no such file: {args.csv_path}")

    with args.csv_path.open() as fh:
        reader = csv.DictReader(fh)
        cols = reader.fieldnames or []
        if set(cols) != {"enhanced_prompt", "enhanced_completion"}:
            print(f"  columns are {cols}")
            print("  expected exactly: ['enhanced_prompt', 'enhanced_completion']")
        rows = list(reader)

    failures: list[tuple[int, list[str]]] = []
    reasons: Counter[str] = Counter()
    mods: Counter[str] = Counter()

    for n, row in enumerate(rows, start=2):   # line 1 is the header
        problems = check_input(row.get("enhanced_prompt") or "")
        problems += check_output(row.get("enhanced_completion") or "",
                                 row.get("enhanced_prompt") or "")
        try:
            mods[json.loads(row["enhanced_prompt"])["job_spec"]["modality"]] += 1
        except Exception:  # noqa: BLE001
            mods["<unreadable>"] += 1
        if problems:
            failures.append((n, problems))
            for p in problems:
                reasons[re.sub(r"\d+", "N", p.split(":")[0])[:60]] += 1

    total = len(rows)
    ok = total - len(failures)
    print(f"\n  {args.csv_path.name}: {total} rows")
    print(f"  passed : {ok}  ({ok / max(1, total):.1%})")
    print(f"  failed : {len(failures)}")

    print("\n  modalities:")
    for m, c in mods.most_common():
        flag = "ok " if m in MODALITIES else "BAD"
        print(f"    {flag} {str(m):<28} {c}")

    if reasons:
        print("\n  most common problems:")
        for r, c in reasons.most_common(12):
            print(f"    {c:>5}  {r}")

    if failures:
        print(f"\n  first {min(args.max_report, len(failures))} failing rows:")
        for line, problems in failures[:args.max_report]:
            print(f"    line {line}: {problems[0]}")

    print()
    if not failures:
        print("  PASS - safe to upload")
        return 0
    print("  FAIL - fix the rows above, then re-run")
    return 1


if __name__ == "__main__":
    sys.exit(main())
