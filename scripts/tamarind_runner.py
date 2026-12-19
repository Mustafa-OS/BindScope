"""Live Tamarind stage: BoltzGen designs binders, Boltz-2 scores selectivity.

The backend imports this module. If it is missing or a job fails, the backend falls
back to saved fixtures, so the demo never depends on a live queue.

    design(spec)          -> [{design_id, sequence, design_iptm, pass_filters}, ...]
    score(spec, designs)  -> the same list with target_scores and interferent_scores

Everything here uses settings verified against the live API on 14 Nov 2026; see
docs/tamarind-notes.md. In particular useMSA is False everywhere, because MSA-on
jobs queue for about half an hour and a designed nanobody has no alignment to find.

Job names are derived from the target, so re-running a target reuses finished jobs
instead of paying for them twice.
"""

from __future__ import annotations

import csv
import io
import json
import re
import sys
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

from selectivity_panel import (ALPHAFOLD_MAX_RESIDUES, SequenceTooLong,  # noqa: E402
                               check_complex, complex_settings, seq_from_pdb)
from tamarind import Tamarind, TamarindError  # noqa: E402
import targets as target_lookup  # noqa: E402

RUNS = ROOT / "data" / "runs"
RUNS.mkdir(parents=True, exist_ok=True)

# BoltzGen's published success rates come from testing ~15 designs selected out of a
# much larger generated pool. Generating only 15 raw designs is why every early run
# returned nothing past the filters.
DEFAULT_NUM_DESIGNS = 100
DEFAULT_BUDGET = 10

POLL_SECONDS = 20
# A BoltzGen run at numDesigns 100 regularly passes an hour. The old
# 3600 gave up while the job was still running on Tamarind and reported
# it as a timeout, which lost six finished runs tonight.
DESIGN_TIMEOUT = 14400
SCORE_TIMEOUT = 1800


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", str(text or "x").lower()).strip("-")[:28]


# --------------------------------------------------------------------------
# Waiting
# --------------------------------------------------------------------------

def wait_for(client: Tamarind, names: list[str], timeout: int) -> dict[str, str]:
    """Poll until every named job leaves a running state. Returns name -> status."""
    started = time.time()
    final: dict[str, str] = {}
    pending = list(names)
    while pending and time.time() - started < timeout:
        for name in list(pending):
            row = client.job_row(name) or {}
            state = str(row.get("JobStatus", "missing"))
            if state.lower() in client.DONE:
                final[name] = state
                pending.remove(name)
            elif state.lower() in {"stopped", "failed", "error"}:
                final[name] = state
                pending.remove(name)
        if pending:
            time.sleep(POLL_SECONDS)
    for name in pending:
        final[name] = "timeout"
    return final


def results_zip(client: Tamarind, job_name: str) -> Path:
    path = RUNS / f"{job_name}.zip"
    if not path.exists() or path.stat().st_size == 0:
        client.download_results(job_name, str(path))
    return path


# --------------------------------------------------------------------------
# BoltzGen
# --------------------------------------------------------------------------

DESIGN_CSV = re.compile(r"(final_designs_metrics|all_designs_metrics).*\.csv$")

SEQ_COLS = ["designed_chain_sequence", "sequence", "binder_sequence"]
IPTM_COLS = ["design_to_target_iptm", "iptm", "interface_iptm"]


def _first(row: dict, names: list[str]):
    for n in names:
        if row.get(n) not in (None, ""):
            return row[n]
    return None


def parse_designs(zip_path: Path) -> list[dict]:
    """Read every design in the pool, best first. Prefers the filtered file."""
    with zipfile.ZipFile(zip_path) as z:
        candidates = [n for n in z.namelist() if DESIGN_CSV.search(n)]
        if not candidates:
            raise TamarindError(f"no design metrics csv in {zip_path.name}: "
                                f"{z.namelist()[:12]}")
        candidates.sort(key=lambda n: ("all_designs" in n, n))
        rows = list(csv.DictReader(io.StringIO(z.read(candidates[0]).decode())))

    out = []
    for i, r in enumerate(rows, 1):
        seq = _first(r, SEQ_COLS)
        if not seq:
            continue
        iptm = _first(r, IPTM_COLS)
        passed = str(r.get("pass_filters", "")).strip().lower() in {"true", "1", "yes"}
        out.append({
            "design_id": f"D{i:03d}",
            "sequence": str(seq).strip(),
            "design_iptm": float(iptm) if iptm not in (None, "") else None,
            "pass_filters": passed,
            "liability_score": r.get("liability_score"),
        })
    out.sort(key=lambda d: (d["pass_filters"], d["design_iptm"] or 0), reverse=True)
    return out


# Model 1 writes a modality from a closed set. BoltzGen names its design tasks
# differently, so the mapping is explicit rather than assumed.
# Verified against Tamarind's own tool schema (data/tamarind_tools.json), not
# guessed. The valid options are exactly:
#   de-novo-nanobody, de-novo-antibody, protein, small-molecule-binder,
#   peptide, cyclotide, protein-redesign, yaml
BINDER_TYPE = {
    "nanobody": "de-novo-nanobody",
    "mini_protein": "protein",
    "peptide": "peptide",
    "small_molecule_binder": "small-molecule-binder",
}

# BoltzGen needs a length range for everything except nanobodies, which have a
# fixed scaffold. Model 1 may or may not supply one.
DEFAULT_LENGTH = {
    "mini_protein": "60-90",
    "peptide": "10-20",
    "small_molecule_binder": "100-150",
}


def _length_range(value) -> str:
    """BoltzGen wants "min,max". Humans and the model write "60-90", "60 to 90",
    [60, 90] or "60". Normalise all of them rather than failing at submit time.
    """
    if isinstance(value, (list, tuple)) and len(value) == 2:
        lo, hi = value
    else:
        nums = re.findall(r"\d+", str(value))
        if not nums:
            raise TamarindError(f"cannot read a length range from {value!r}")
        if len(nums) == 1:
            lo = hi = int(nums[0])
        else:
            lo, hi = int(nums[0]), int(nums[1])
    lo, hi = int(lo), int(hi)
    if lo > hi:
        lo, hi = hi, lo
    return f"{lo},{hi}"


def build_design_settings(spec: dict, num_designs: int, budget: int) -> tuple[str, dict]:
    """Turn a Model 1 job spec into BoltzGen settings. Returns (job_name, settings).

    This is the seam between the fine-tune and the science tool, so everything the
    model could get wrong is pinned here rather than trusted.
    """
    target = spec.get("target") or {}
    modality = spec.get("modality")
    if modality not in BINDER_TYPE:
        raise TamarindError(
            f"modality {modality!r} is not one BoltzGen can design; "
            f"expected one of {sorted(BINDER_TYPE)}"
        )

    # The model's n_designs reflects how many you would test in a lab. BoltzGen
    # needs the raw pool, which is far larger - see docs/design-results.md.
    requested = spec.get("n_designs") or 0
    pool = max(int(num_designs), int(requested))

    settings = {
        "binderType": BINDER_TYPE[modality],
        "numDesigns": pool,
        "budget": budget,
    }

    # A small molecule has no structure to design against - it IS the ligand - so
    # never go looking for a PDB entry for one.
    if modality != "small_molecule_binder":
        settings["targetFile"] = _target_pdb(target).read_text()

    if modality not in ("nanobody", "small_molecule_binder"):
        length = spec.get("length_range") or DEFAULT_LENGTH.get(modality)
        if not length:
            raise TamarindError(f"{modality} needs a length_range and none was given")
        settings["lengthRange"] = _length_range(length)

    if modality == "small_molecule_binder":
        # A small-molecule target is a ligand, not a structure file. Tamarind's
        # schema confirms targetFile does not apply to this task.
        smiles = target.get("smiles")
        if not smiles:
            raise TamarindError(
                "small-molecule binder design needs target.smiles and none was given")
        settings["targetLigandFormat"] = "smiles"
        settings["targetSmiles"] = smiles

    name = f"{slug(target.get('name'))}-{modality}-n{pool}"[:60]
    return name, settings


def design(spec: dict, num_designs: int = DEFAULT_NUM_DESIGNS,
           budget: int = DEFAULT_BUDGET, wait: bool = True) -> list[dict]:
    client = Tamarind()
    name, settings = build_design_settings(spec, num_designs, budget)

    row = client.job_row(name)
    if not row:
        check = client.validate("boltzgen", settings, job_name=name)
        if not check.get("valid"):
            raise TamarindError(f"BoltzGen rejected the job: {check.get('error')}")
        client.submit_job(name, "boltzgen", settings)

    if not wait:
        return []

    status = wait_for(client, [name], DESIGN_TIMEOUT)[name]
    if status.lower() not in client.DONE:
        raise TamarindError(f"design job {name} ended as {status}")
    return parse_designs(results_zip(client, name))


def _target_pdb(target: dict) -> Path:
    """A structure file for the target, fetched and cached if we do not have it."""
    pdb_id = target.get("pdb_id")
    if pdb_id:
        return target_lookup.fetch_structure(pdb_id)
    accession = target.get("uniprot")
    if not accession:
        raise TamarindError(f"no pdb_id and no uniprot for target {target}")
    ids = target_lookup.pdb_ids_for(accession)
    if not ids:
        raise TamarindError(f"no PDB structure found for {accession}")
    return target_lookup.fetch_structure(ids[0])


# --------------------------------------------------------------------------
# Boltz-2 selectivity panel
# --------------------------------------------------------------------------

def _partner_sequence(entry: dict) -> str:
    if entry.get("sequence"):
        return entry["sequence"]
    accession = entry.get("uniprot")
    if accession:
        return target_lookup.uniprot_entry(accession)["sequence"]
    pdb_id = entry.get("pdb_id")
    if pdb_id:
        return seq_from_pdb(target_lookup.fetch_structure(pdb_id))
    raise TamarindError(f"cannot resolve a sequence for {entry}")


def _iptm(zip_path: Path) -> dict:
    with zipfile.ZipFile(zip_path) as z:
        if "metrics.csv" not in z.namelist():
            return {}
        rows = list(csv.DictReader(io.StringIO(z.read("metrics.csv").decode())))
        if not rows:
            return {}
        r = rows[0]
        # Boltz writes "iptm"; AlphaFold writes "ipTM", "pTM", "Avg pLDDT".
        # Matching case-sensitively silently returned nothing for every
        # AlphaFold job, so the second opinion read as unavailable when all
        # three jobs had in fact completed.
        lower = {k.strip().lower().replace(" ", "_"): v for k, v in r.items()}
        wanted = {
            "iptm": ("iptm", "ip_tm"),
            "protein_iptm": ("protein_iptm",),
            "ptm": ("ptm", "p_tm"),
            "complex_plddt": ("complex_plddt", "avg_plddt"),
            "confidence_score": ("confidence_score",),
        }
        out = {}
        for name, keys in wanted.items():
            for key in keys:
                value = lower.get(key)
                if value not in ("", None):
                    try:
                        out[name] = float(value)
                    except (TypeError, ValueError):
                        continue
                    break
        return out


def score(spec: dict, designs: list[dict], top_k: int = 5) -> list[dict]:
    """Score the top_k designs against the target and every interferent."""
    client = Tamarind()
    target = spec.get("target") or {}
    stem = slug(target.get("name"))

    target_seq = _partner_sequence(target)
    interferents = [
        {"name": i.get("name"), "sequence": _partner_sequence(i)}
        for i in (spec.get("interferents") or [])
    ]

    chosen = designs[:top_k]
    submitted: list[tuple[str, dict, str, str]] = []

    for d in chosen:
        pairs = [("target", target.get("name") or "target", target_seq)]
        pairs += [("interferent", i["name"], i["sequence"]) for i in interferents]
        for role, label, partner_seq in pairs:
            job = f"{stem}-{d['design_id']}-{slug(label)}"[:60]
            settings = complex_settings(d["sequence"], partner_seq)
            if not client.job_row(job):
                check = client.validate("boltz", settings, job_name=job)
                if not check.get("valid"):
                    print(f"  {job}: rejected - {check.get('error')}")
                    continue
                client.submit_job(job, "boltz", settings)
            submitted.append((job, d, role, label))

    wait_for(client, sorted({j for j, *_ in submitted}), SCORE_TIMEOUT)

    by_design: dict[str, dict] = {d["design_id"]: {"target": None, "inter": []}
                                  for d in chosen}
    for job, d, role, label in submitted:
        row = client.job_row(job) or {}
        if str(row.get("JobStatus", "")).lower() not in client.DONE:
            continue
        scores = _iptm(results_zip(client, job))
        if "iptm" not in scores:
            continue
        if role == "target":
            by_design[d["design_id"]]["target"] = {
                "iptm": scores["iptm"], "confidence": scores.get("complex_plddt")}
        else:
            by_design[d["design_id"]]["inter"].append(
                {"name": label, "iptm": scores["iptm"]})

    out = []
    for d in chosen:
        got = by_design[d["design_id"]]
        if not got["target"]:
            continue
        out.append({**d,
                    "target_scores": got["target"],
                    "interferent_scores": got["inter"]})
    return out


# --------------------------------------------------------------------------

def run(spec: dict, num_designs: int = DEFAULT_NUM_DESIGNS, top_k: int = 5) -> list[dict]:
    designs = design(spec, num_designs=num_designs)
    print(f"  {len(designs)} designs, "
          f"{sum(1 for d in designs if d['pass_filters'])} passed filters")
    return score(spec, designs, top_k=top_k)


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("--spec", help="a job_spec json file")
    ap.add_argument("--designs", type=int, default=DEFAULT_NUM_DESIGNS)
    ap.add_argument("--top-k", type=int, default=5)
    ap.add_argument("--parse-only", help="parse an existing results zip")
    args = ap.parse_args()

    if args.parse_only:
        for d in parse_designs(Path(args.parse_only))[:20]:
            print(f"  {d['design_id']}  iptm={d['design_iptm']}  "
                  f"pass={d['pass_filters']}  len={len(d['sequence'])}")
        raise SystemExit(0)

    spec = json.loads(Path(args.spec).read_text())
    results = run(spec, num_designs=args.designs, top_k=args.top_k)
    print(json.dumps(results, indent=2)[:3000])


# --------------------------------------------------------------------------
# Second opinion: AlphaFold
# --------------------------------------------------------------------------

def alphafold_settings(binder: str, partner: str) -> dict:
    """AlphaFold2 on the same two-chain complex Boltz-2 scored.

    Two independent predictors agreeing on a candidate is much stronger evidence
    than one, and where they disagree that is worth knowing before anyone orders
    a gene. MSA is off for the same reason as everywhere else: a designed binder
    has no evolutionary history for an alignment to find, and MSA-on jobs queue
    for about half an hour.
    """
    return {
        "sequence": check_complex(binder, partner, ALPHAFOLD_MAX_RESIDUES,
                                  "alphafold"),
        "numModels": "1",
        "numRecycles": 1,
        "useMSA": False,
    }


def second_opinion(spec: dict, designs: list[dict], top_k: int = 3) -> list[dict]:
    """Re-score the top candidates against the target with AlphaFold.

    Returns the same list with an `alphafold` block added where a job succeeded.
    Failure is not fatal: a missing second opinion is reported as missing.
    """
    client = Tamarind()
    target = spec.get("target") or {}
    stem = slug(target.get("name"))
    target_seq = _partner_sequence(target)

    submitted = []
    for d in designs[:top_k]:
        job = f"{stem}-{d['design_id']}-af"[:60]
        settings = alphafold_settings(d["sequence"], target_seq)
        if not client.job_row(job):
            check = client.validate("alphafold", settings, job_name=job)
            if not check.get("valid"):
                print(f"  {job}: rejected - {check.get('error')}")
                continue
            client.submit_job(job, "alphafold", settings)
        submitted.append((job, d))

    wait_for(client, sorted({j for j, _ in submitted}), SCORE_TIMEOUT)

    by_id = {}
    for job, d in submitted:
        row = client.job_row(job) or {}
        if str(row.get("JobStatus", "")).lower() not in client.DONE:
            continue
        scores = _iptm(results_zip(client, job))
        if scores:
            by_id[d["design_id"]] = scores

    # Return EVERY design, not just the ones re-scored. Returning the slice
    # meant a caller who wrote the result back to a fixture silently dropped
    # the designs that were not in the top k - which is exactly what happened
    # to the gliadin fixture, losing two measured candidates.
    out = list(designs[top_k:])
    for d in designs[:top_k]:
        af = by_id.get(d["design_id"])
        out.append({**d, "alphafold": af or {"unavailable": True}})
    # Keep the original ranking: scored designs first, then the rest.
    order = {d["design_id"]: i for i, d in enumerate(designs)}
    return sorted(out, key=lambda d: order.get(d["design_id"], 999))


def agreement(candidate: dict) -> dict:
    """Do the two predictors agree about this candidate?"""
    boltz = (candidate.get("target_scores") or {}).get("iptm")
    af = candidate.get("alphafold") or {}
    other = af.get("iptm") or af.get("protein_iptm")
    if boltz is None or other is None:
        return {"compared": False,
                "note": "only one predictor returned a score for this candidate"}
    gap = abs(float(boltz) - float(other))
    return {
        "compared": True,
        "boltz2_iptm": round(float(boltz), 4),
        "alphafold_iptm": round(float(other), 4),
        "gap": round(gap, 4),
        # A gap this size means the two models are telling different stories and
        # the candidate should not be trusted on either number alone.
        "agree": gap <= 0.15,
    }
