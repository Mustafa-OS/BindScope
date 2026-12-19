"""Verify every scientific identifier in a job spec against its source of truth.

Claude writes the research brief and Model 1 copies identifiers out of it. Neither
is a database. This module treats both as untrusted and checks every accession,
structure id and sequence against UniProt and the RCSB PDB, correcting what it can
and flagging what it cannot.

Nothing downstream should use an identifier that has not been through here.

    python scripts/verify.py data/runs/<run_id>.json
"""

from __future__ import annotations

import difflib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import targets as target_lookup  # noqa: E402


def _names_for(entry: dict) -> list[str]:
    out = [entry.get("name"), entry.get("gene")]
    out += entry.get("all_names") or []
    out += entry.get("genes") or []
    return [str(x).lower() for x in out if x]


# Words that carry no identity: UniProt and a human write them differently.
NOISE = {
    "human", "homo", "sapiens", "protein", "muscle", "type", "chain", "subunit",
    "precursor", "isoform", "the", "a", "of", "and", "recombinant", "mature",
    "soluble", "serum", "plasma", "alpha", "beta", "gamma",
}


# Clinical naming marks the unprocessed form with a prefix that UniProt does not
# carry: procalcitonin is the precursor of calcitonin, and both are P01258.
# Stripping the prefix is a real naming convention, not a fuzzy-match hack.
PRECURSOR_PREFIX = ("prepro", "pro", "pre")


def _strip_precursor(token: str) -> str:
    for prefix in PRECURSOR_PREFIX:
        if token.startswith(prefix) and len(token) > len(prefix) + 3:
            return token[len(prefix):]
    return token


def _tokens(text: str) -> set[str]:
    cleaned = re.sub(r"[^a-z0-9]+", " ", (text or "").lower())
    out = set()
    for t in cleaned.split():
        if not t or t in NOISE:
            continue
        out.add(t)
        stripped = _strip_precursor(t)
        if stripped != t and stripped not in NOISE:
            out.add(stripped)
    return out


def _matches(claimed: str, official: dict) -> bool:
    """Does the name the model used plausibly describe this UniProt entry?

    Compares word sets, not substrings. UniProt writes "Troponin I, cardiac muscle"
    where a person writes "human cardiac troponin I (cTnI)" - the same protein with
    the words reordered and decorated. Substring matching calls that a mismatch and
    cries wolf on every single entity, which makes the check worthless.
    """
    want = _tokens(claimed)
    if not want:
        return False

    # Numbers in a protein name are identity, not decoration. Interleukin-6 and
    # interleukin-8 are different proteins; so are S100A8 and S100A12. Fuzzy
    # string similarity rates those pairs at over 0.9, so the digits are checked
    # before any similarity rule gets a say.
    want_digits = set(re.findall(r"\d+", claimed or ""))
    have_digits = set(re.findall(r"\d+", " ".join(_names_for(official))))
    if want_digits and have_digits and not (want_digits & have_digits):
        return False

    for candidate in _names_for(official):
        have = _tokens(candidate)
        if not have:
            continue
        overlap = want & have
        # Either side being essentially contained in the other is a match: a gene
        # symbol like "CRP" is a subset of "C-reactive protein" and vice versa.
        if overlap and (len(overlap) / min(len(want), len(have))) >= 0.6:
            return True
        if difflib.SequenceMatcher(
                None, " ".join(sorted(want)), " ".join(sorted(have))).ratio() > 0.8:
            return True

    # Symbols concatenate what people space out: "Pentraxin 3" is the same
    # protein as "Pentraxin-related protein PTX3", but they share only the token
    # "pentraxin" because the number lives inside the symbol. If every token the
    # person wrote appears somewhere in the entry's names run together, it is
    # the same protein.
    # Every token must be substantial: a word of three or more letters, or a
    # pure number. A bare letter matches almost anything, which would make
    # "troponin T" indistinguishable from "troponin I".
    def substantial(t: str) -> bool:
        return t.isdigit() or len(t) >= 3

    if want and all(substantial(t) for t in want):
        joined = re.sub(r"[^a-z0-9]+", "", " ".join(_names_for(official)))
        if joined and all(t in joined for t in want):
            return True
    return False


def verify_entity(entity: dict, role: str) -> dict:
    """Check one target or interferent. Returns a report; edits entity in place."""
    report = {"role": role, "claimed_name": entity.get("name"),
              "claimed_uniprot": entity.get("uniprot"),
              "claimed_pdb": entity.get("pdb_id"),
              "status": "unchecked", "corrections": [], "problems": []}

    accession = (entity.get("uniprot") or "").strip().upper()
    if not accession:
        if str(entity.get("type")) == "small_molecule":
            report["status"] = "small_molecule_not_checked"
        else:
            report["problems"].append("no UniProt accession to verify")
            report["status"] = "unverifiable"
        return report

    try:
        official = target_lookup.uniprot_entry(accession)
    except Exception as exc:  # noqa: BLE001
        report["problems"].append(
            f"UniProt {accession} could not be fetched: {type(exc).__name__}")
        report["status"] = "lookup_failed"
        return report

    report["official_name"] = official.get("name")
    report["official_gene"] = official.get("gene")
    report["official_length"] = official.get("length")

    if not _matches(entity.get("name"), official):
        report["problems"].append(
            f"name {entity.get('name')!r} does not match UniProt {accession} "
            f"({official.get('name')!r})"
        )
        report["status"] = "mismatch"
    else:
        report["status"] = "verified"

    # Replace soft values with authoritative ones.
    for field, value in (("sequence", official.get("sequence")),
                         ("length", official.get("length")),
                         ("mass_da", official.get("mass_da")),
                         ("official_name", official.get("name"))):
        if value and entity.get(field) != value:
            entity[field] = value
            report["corrections"].append(field)

    # The PDB id the model wrote may be real, wrong, or for a different protein.
    claimed_pdb = (entity.get("pdb_id") or "").strip().upper()
    try:
        known = [p.upper() for p in target_lookup.pdb_ids_for(accession, limit=50)]
    except Exception:  # noqa: BLE001
        known = []

    if claimed_pdb and known and claimed_pdb not in known:
        report["problems"].append(
            f"PDB {claimed_pdb} is not listed for {accession}; "
            f"replaced with {known[0]}")
        entity["pdb_id"] = known[0]
        report["corrections"].append("pdb_id")
        report["status"] = "corrected" if report["status"] != "mismatch" else "mismatch"
    elif not claimed_pdb and known:
        entity["pdb_id"] = known[0]
        report["corrections"].append("pdb_id")
    elif claimed_pdb and not known:
        report["problems"].append(
            f"could not list PDB entries for {accession}; left {claimed_pdb} as given")

    entity["verified"] = report["status"] in {"verified", "corrected"}
    entity["verified_against"] = f"UniProt {accession}"
    return report


def verify_spec(spec: dict) -> tuple[dict, list[dict]]:
    """Verify the target and every interferent. Returns the spec and the reports."""
    reports = []
    target = spec.get("target") if isinstance(spec.get("target"), dict) else {}
    if target:
        reports.append(verify_entity(target, "target"))

    target_acc = (target.get("uniprot") or "").strip().upper()

    for i, inter in enumerate(spec.get("interferents") or [], 1):
        if not isinstance(inter, dict):
            continue
        report = verify_entity(inter, f"interferent_{i}")

        # One precursor yields several named peptides. Procalcitonin, calcitonin
        # and katacalcin all come from CALCA / P01258, so UniProt's name for the
        # accession will not match any of them individually. That is a cleavage
        # product, not a wrong identifier, and it is exactly the hardest kind of
        # interferent to design against - so it must not be dismissed as an error.
        acc = (inter.get("uniprot") or "").strip().upper()
        if report["status"] == "mismatch" and acc and acc == target_acc:
            report["status"] = "cleavage_product"
            report["problems"] = [
                f"shares accession {acc} with the target: a cleavage product of the "
                f"same precursor, not a different protein"
            ]
            inter["shares_precursor_with_target"] = True
            inter["verified"] = True

        reports.append(report)

    return spec, reports


def summarise(reports: list[dict]) -> dict:
    return {
        "checked": len(reports),
        "verified": sum(1 for r in reports
                        if r["status"] in {"verified", "corrected", "cleavage_product"}),
        "corrected": sum(1 for r in reports if r["corrections"]),
        "mismatched": sum(1 for r in reports if r["status"] == "mismatch"),
        "cleavage_products": sum(1 for r in reports
                                 if r["status"] == "cleavage_product"),
        "unverifiable": sum(1 for r in reports
                            if r["status"] in {"unverifiable", "lookup_failed"}),
    }




# A regression suite for the name matcher, because every fix to it so far has
# broken something else. Run: python scripts/verify.py --test
MATCH_CASES = [
    ("Pentraxin 3", "Pentraxin-related protein PTX3", "PTX3", True),
    ("interleukin 6", "Interleukin-6", "IL6", True),
    ("S100A12", "Protein S100-A12", "S100A12", True),
    ("human procalcitonin (PCT)", "Calcitonin", "CALCA", True),
    ("C-reactive protein", "C-reactive protein", "CRP", True),
    ("CRP", "C-reactive protein", "CRP", True),
    ("cardiac troponin I", "Troponin I, cardiac muscle", "TNNI3", True),
    ("serum albumin", "Albumin", "ALB", True),
    ("proinsulin", "Insulin", "INS", True),
    ("interleukin 8", "Interleukin-6", "IL6", False),
    ("S100A8", "Protein S100-A12", "S100A12", False),
    ("troponin T", "Troponin I, cardiac muscle", "TNNI3", False),
    ("Rheumatoid factor", "Immunoglobulin heavy constant mu", "IGHM", False),
    ("myoglobin", "Pentraxin-related protein PTX3", "PTX3", False),
    ("haemoglobin", "C-reactive protein", "CRP", False),
]


def run_match_tests() -> int:
    failures = 0
    for claimed, official_name, gene, expected in MATCH_CASES:
        official = {"name": official_name, "all_names": [official_name], "gene": gene}
        got = _matches(claimed, official)
        if got != expected:
            failures += 1
            print(f"  FAIL {claimed!r} vs {official_name!r}: "
                  f"expected {expected}, got {got}")
    print(f"{len(MATCH_CASES) - failures}/{len(MATCH_CASES)} name-matching cases pass")
    return failures


if __name__ == "__main__":
    if "--test" in sys.argv:
        raise SystemExit(1 if run_match_tests() else 0)
    if len(sys.argv) < 2:
        raise SystemExit("usage: python scripts/verify.py <run or spec json> | --test")
    data = json.loads(Path(sys.argv[1]).read_text())
    spec = data.get("job_spec", data)
    spec, reports = verify_spec(spec)
    for r in reports:
        print(f"\n{r['role']}: {r['claimed_name']}")
        print(f"  claimed   uniprot={r['claimed_uniprot']} pdb={r['claimed_pdb']}")
        print(f"  official  {r.get('official_name')} "
              f"({r.get('official_length')} aa)")
        print(f"  status    {r['status']}")
        if r["corrections"]:
            print(f"  corrected {', '.join(r['corrections'])}")
        for p in r["problems"]:
            print(f"  PROBLEM   {p}")
    print("\n" + json.dumps(summarise(reports), indent=2))
