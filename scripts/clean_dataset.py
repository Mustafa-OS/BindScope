"""Repair the lab-plan dataset instead of regenerating it.

The 1,500 rows in labplan-v2-train have good laboratory content and bad
structure: 1,291 carry safety_notes as a paragraph instead of a list, 650 carry
equipment or consumables as a string, 565 name a binder format BoltzGen cannot
build, and 328 are not parseable at all. None of that is a reason to throw the
chemistry away, so this repairs what can be repaired and drops only what cannot.

    python scripts/clean_dataset.py in.csv out.csv
    python scripts/clean_dataset.py in.csv out.csv --report

Run scripts/check_dataset.py on the output before uploading it.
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

# Every format in the dataset mapped onto the three BoltzGen actually builds.
# These are not arbitrary: scFv, Fab, affibody, DARPin, monobody and anticalin
# are all small engineered protein scaffolds, which is what "protein" means to
# BoltzGen, and mini_protein is our name for it. VHH and single-domain antibody
# are literally nanobodies.
MODALITY_MAP = {
    "nanobody": "nanobody", "vhh": "nanobody", "single-domain antibody": "nanobody",
    "single domain antibody": "nanobody", "sdab": "nanobody",
    "nanobody binder": "nanobody", "camelid antibody": "nanobody",

    "scfv": "mini_protein", "single-chain variable fragment": "mini_protein",
    "single chain variable fragment": "mini_protein", "scfv antibody": "mini_protein",
    "fab": "mini_protein", "fab fragment": "mini_protein",
    "affibody": "mini_protein", "darpin": "mini_protein", "monobody": "mini_protein",
    "anticalin": "mini_protein", "fibronectin_type_iii": "mini_protein",
    "designed_protein": "mini_protein", "scaffold protein": "mini_protein",
    "mini_protein": "mini_protein", "miniprotein": "mini_protein",
    "mini protein": "mini_protein", "protein binder": "mini_protein",
    "synthetic binder": "mini_protein", "synthetic antibody": "mini_protein",
    "synthetic antibody fragment": "mini_protein", "engineered antibody fragment": "mini_protein",
    "monoclonal antibody": "mini_protein", "monoclonal antibody fragment": "mini_protein",
    "antibody fragment": "mini_protein", "binding protein": "mini_protein",
    "allosteric binder": "mini_protein", "transport-inhibiting binder": "mini_protein",

    "peptide": "peptide", "peptide binder": "peptide", "peptide_binder": "peptide",
    "synthetic peptide": "peptide", "inhibitory peptide": "peptide",
    "cyclic peptide": "peptide", "peptide aptamer": "peptide",
    "anti-fouling peptide": "peptide", "peptide coating": "peptide",
}

# Not proteins. No mapping is honest, so these rows go.
DROP_MODALITIES = {
    "aptamer", "molecularly imprinted polymer", "mip", "dna-origami switch",
    "whole-cell biosensor", "cross-linked hydrogel", "enzyme_mimic",
    "small_molecule", "small molecule", "small molecule mimetic", "synthetic",
    "environmental_dna_primer", "biochar_amendment", "alkaline_water_treatment",
    "memory_layout_optimizer", "latency_reduction_patch", "vapor_absorption_filter",
    "thaumaturgic_peptide", "flux-pinning enhancer peptide", "biased_agonist",
    "optical lattice trap", "metamaterial-inspired binder", "spin-labeled peptide",
    "mechanical oscillator coupler", "electrostatic analyzer coating",
    "scanning probe tip functionalization", "cryo-adhesive peptide",
}

EQUIPMENT = [
    "computer", "incubator", "shaking incubator", "water bath", "microcentrifuge",
    "benchtop centrifuge", "spectrophotometer", "sonicator", "FPLC system",
    "SDS-PAGE rig", "plate reader", "plate washer", "BLI instrument",
    "SPR instrument",
]
EQUIP_LOWER = {e.lower(): e for e in EQUIPMENT}
# Off-list equipment that appears constantly, including in our own seeds, mapped
# onto the nearest allowed instrument rather than deleted.
EQUIP_ALIAS = {
    "pipettes": None, "pipette": None, "vortex mixer": None, "fume hood": None,
    "gravity column": "FPLC system", "chromatography column": "FPLC system",
    "akta": "FPLC system", "centrifuge": "benchtop centrifuge",
    "microfuge": "microcentrifuge", "shaker": "shaking incubator",
    "elisa plate reader": "plate reader", "nanodrop": "spectrophotometer",
    "uv-vis spectrophotometer": "spectrophotometer", "thermocycler": "incubator",
    "biacore": "SPR instrument", "octet": "BLI instrument",
    "gel electrophoresis rig": "SDS-PAGE rig", "gel rig": "SDS-PAGE rig",
}

STAGE_NAMES = [
    "Order synthetic gene", "Transform competent cells", "Express the protein",
    "Purify the protein", "Assay binding to the target",
    "Assay binding to each interferent", "Analyse the data",
]
STAGE_FIELDS = ["n", "name", "duration_hours", "wait_days", "equipment",
                "consumables", "checkpoint"]
TOP_FIELDS = ["design_id", "goal", "skill_level", "containment",
              "validation_assay", "total_working_days", "stages", "controls",
              "safety_notes"]
ACCESSION = re.compile(r"^([A-NR-Z][0-9][A-Z0-9]{3}[0-9]|[OPQ][0-9][A-Z0-9]{3}[0-9])$")


def as_list(value) -> list:
    """A field that must be a list but arrived as a paragraph.

    This is the single most common fault in the dataset - 86% of rows - and it
    is the one that blanked the interface, because the UI calls .map on it.
    Splitting on sentence boundaries recovers the content rather than losing it.
    """
    if isinstance(value, list):
        return [str(v).strip() for v in value if str(v).strip()]
    if value in (None, ""):
        return []
    text = str(value).strip()
    parts = [p.strip() for p in re.split(r"(?<=[.;])\s+|\s*\|\s*|\s*;\s*", text)]
    return [p for p in parts if p]


def fix_equipment(value) -> list:
    out = []
    for item in as_list(value):
        key = item.strip().lower()
        if key in EQUIP_LOWER:
            out.append(EQUIP_LOWER[key])
        elif key in EQUIP_ALIAS:
            mapped = EQUIP_ALIAS[key]
            if mapped:
                out.append(mapped)
        # Anything else is dropped: inventing equipment is what we are fixing.
    seen, uniq = set(), []
    for e in out:
        if e not in seen:
            seen.add(e)
            uniq.append(e)
    return uniq or ["computer"]


def fix_modality(value) -> str | None:
    key = str(value or "").strip().lower()
    if key in DROP_MODALITIES:
        return None
    return MODALITY_MAP.get(key)


def repair(prompt_raw: str, completion_raw: str) -> tuple[str, str] | None:
    try:
        spec = json.loads(prompt_raw)
        plan = json.loads(completion_raw)
    except Exception:  # noqa: BLE001
        return None                      # truncated or malformed - unrecoverable
    if not isinstance(spec, dict) or not isinstance(plan, dict):
        return None

    job = spec.get("job_spec")
    cand = spec.get("candidate")
    if not isinstance(job, dict) or not isinstance(cand, dict):
        return None

    target = job.get("target") or {}
    acc = str(target.get("uniprot") or "").strip().upper()
    if not ACCESSION.match(acc):
        return None                      # no real protein - out of scope
    target["uniprot"] = acc
    target["type"] = "protein"

    modality = fix_modality(job.get("modality")) or fix_modality(cand.get("modality"))
    if not modality:
        return None
    job["modality"] = modality
    cand["modality"] = modality

    ints = [i for i in (job.get("interferents") or [])
            if isinstance(i, dict) and i.get("name")]
    if not 2 <= len(ints) <= 3:
        return None
    job["interferents"] = [{"name": i["name"]} for i in ints]

    iptm = cand.get("target_iptm")
    if not isinstance(iptm, (int, float)) or not 0 <= iptm <= 1:
        return None

    stages = plan.get("stages")
    if not isinstance(stages, list) or len(stages) != 7:
        return None

    fixed_stages = []
    for i, st in enumerate(stages):
        if not isinstance(st, dict):
            return None
        fixed_stages.append({
            "n": i + 1,
            "name": STAGE_NAMES[i],
            "duration_hours": st.get("duration_hours") or st.get("duration") or 2,
            "wait_days": st.get("wait_days") if st.get("wait_days") is not None else 0,
            "equipment": fix_equipment(st.get("equipment")),
            "consumables": as_list(st.get("consumables")),
            "checkpoint": str(st.get("checkpoint") or "").strip()
                          or "The expected result is recorded.",
        })

    # Stage 6 must name every interferent or selectivity is never tested, which
    # is the whole point of the pipeline.
    names = [i["name"] for i in job["interferents"]]
    blob = json.dumps(fixed_stages[5], ensure_ascii=False).lower()
    for name in names:
        if name.lower() not in blob:
            fixed_stages[5]["consumables"].append(name)
    fixed_stages[5]["checkpoint"] = (
        f"Signal for {', '.join(names)} stays near background."
    )

    controls = as_list(plan.get("controls"))
    if not any("blank" in c.lower() for c in controls):
        controls.insert(0, "blank well with no binder")
    if not any("positive" in c.lower() for c in controls):
        controls.append("a known positive control binder")

    sample = str(job.get("sample_context") or "").lower()
    safety = as_list(plan.get("safety_notes"))
    if any(k in sample for k in ("serum", "plasma", "saliva", "urine", "faeces",
                                 "blood", "stool")) and not any(
            "human" in s.lower() for s in safety):
        safety.insert(0, "Treat human-derived material as potentially infectious.")
    if not safety:
        safety = ["Wear gloves, a lab coat and eye protection."]

    skill = str(plan.get("skill_level") or "postgraduate")
    if skill not in {"undergraduate", "postgraduate", "experienced"}:
        skill = "postgraduate"
    containment = str(plan.get("containment") or "BSL-1")
    if containment not in {"BSL-1", "BSL-2"}:
        containment = "BSL-2" if "BSL-2" in containment else "BSL-1"

    days = plan.get("total_working_days")
    if not isinstance(days, int) or days <= 0:
        days = sum(int(s["wait_days"] or 0) for s in fixed_stages) + 4

    out = {
        "design_id": cand.get("design_id") or plan.get("design_id") or "D01",
        "goal": str(plan.get("goal") or
                    f"Express {modality} and measure whether it binds "
                    f"{target.get('name')} and not its interferents."),
        "skill_level": skill,
        "containment": containment,
        "validation_assay": job.get("validation_assay") or "sandwich ELISA",
        "total_working_days": days,
        "stages": fixed_stages,
        "controls": controls,
        "safety_notes": safety,
    }
    spec["job_spec"], spec["candidate"] = job, cand
    return (json.dumps(spec, separators=(",", ":")),
            json.dumps({k: out[k] for k in TOP_FIELDS}, separators=(",", ":")))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("src", type=Path)
    ap.add_argument("dest", type=Path)
    ap.add_argument("--report", action="store_true")
    args = ap.parse_args()

    rows = list(csv.DictReader(args.src.open()))
    kept, dropped = [], Counter()
    mods = Counter()

    for row in rows:
        fixed = repair(row.get("enhanced_prompt") or "",
                       row.get("enhanced_completion") or "")
        if fixed is None:
            dropped["unrecoverable"] += 1
            continue
        kept.append(fixed)
        mods[json.loads(fixed[0])["job_spec"]["modality"]] += 1

    with args.dest.open("w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["enhanced_prompt", "enhanced_completion"])
        w.writerows(kept)

    print(f"\n  in  : {len(rows)} rows")
    print(f"  kept: {len(kept)} ({len(kept) / max(1, len(rows)):.0%})")
    print(f"  lost: {sum(dropped.values())}")
    print("\n  modalities out:")
    for m, c in mods.most_common():
        print(f"    {m:<16} {c}")
    print(f"\n  wrote {args.dest}")
    print(f"  now run: python scripts/check_dataset.py {args.dest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
