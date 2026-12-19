"""Fetch target sequences and structures from UniProt and the RCSB PDB.

No API keys needed. Everything is cached on disk so the demo never depends on
these services being up.

    python scripts/targets.py P02741            # UniProt entry + sequence
    python scripts/targets.py --pdb 1B09        # structure file
    python scripts/targets.py --demo            # everything the demo needs
"""

import argparse
import json
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "targets"
CACHE.mkdir(parents=True, exist_ok=True)

UNIPROT = "https://rest.uniprot.org/uniprotkb"
RCSB_FILES = "https://files.rcsb.org/download"
RCSB_SEARCH = "https://search.rcsb.org/rcsbsearch/v2/query"

# Everything the demo needs. pdb_id is None where we resolve it by search.
DEMO_TARGETS = {
    "CRP": {"uniprot": "P02741", "pdb_id": "1B09", "name": "C-reactive protein"},
    "TNNI3": {"uniprot": "P19429", "pdb_id": "1J1E", "name": "cardiac troponin I"},
    "IL6": {"uniprot": "P05231", "pdb_id": "1ALU", "name": "interleukin-6"},
    "PCT": {"uniprot": "P01258", "pdb_id": None, "name": "procalcitonin"},
}

DEMO_INTERFERENTS = {
    "ALB": {"uniprot": "P02768", "pdb_id": "1AO6", "name": "serum albumin"},
    "IGG": {"uniprot": "P01857", "pdb_id": None, "name": "immunoglobulin G heavy constant gamma 1"},
    "SAA": {"uniprot": "P0DJI8", "pdb_id": None, "name": "serum amyloid A-1"},
    "TNNI2": {"uniprot": "P48788", "pdb_id": None, "name": "skeletal troponin I"},
    "MB": {"uniprot": "P02144", "pdb_id": "3RGK", "name": "myoglobin"},
    "IL8": {"uniprot": "P10145", "pdb_id": None, "name": "interleukin-8"},
    "IL6R": {"uniprot": "P08887", "pdb_id": None, "name": "interleukin-6 receptor"},
    "CALCA": {"uniprot": "P01258", "pdb_id": None, "name": "calcitonin"},
}


def _get(client, url, **kw):
    r = client.get(url, timeout=30.0, follow_redirects=True, **kw)
    r.raise_for_status()
    return r


def uniprot_entry(accession: str) -> dict:
    """Name, mass, length and sequence for a UniProt accession. Cached."""
    path = CACHE / f"{accession}.json"
    if path.exists():
        return json.loads(path.read_text())

    with httpx.Client() as client:
        data = _get(client, f"{UNIPROT}/{accession}.json").json()

    seq = data.get("sequence", {})
    desc = data.get("proteinDescription", {})
    names = desc.get("recommendedName", {})

    # A UniProt entry carries more than one name, and the one a person uses is
    # often not the recommended one. P01258 is recommended as "Calcitonin" but
    # also contains procalcitonin and katacalcin, which are what a diagnostics
    # person actually says. Collect every name the entry offers, or the identity
    # check raises false alarms on correct accessions.
    all_names = []

    def _add(block):
        if not isinstance(block, dict):
            return
        full = block.get("fullName", {}).get("value")
        if full:
            all_names.append(full)
        for short in block.get("shortNames", []) or []:
            if short.get("value"):
                all_names.append(short["value"])

    _add(names)
    for alt in desc.get("alternativeNames", []) or []:
        _add(alt)
    for part in desc.get("contains", []) or []:
        _add(part.get("recommendedName", {}))
        for alt in part.get("alternativeNames", []) or []:
            _add(alt)

    genes = [g.get("geneName", {}).get("value")
             for g in (data.get("genes") or []) if g.get("geneName")]

    entry = {
        "accession": accession,
        "name": names.get("fullName", {}).get("value"),
        "all_names": sorted(set(n for n in all_names if n)),
        "gene": genes[0] if genes else None,
        "genes": genes,
        "length": seq.get("length"),
        "mass_da": seq.get("molWeight"),
        "sequence": seq.get("value"),
        "organism": data.get("organism", {}).get("scientificName"),
    }
    path.write_text(json.dumps(entry, indent=2))
    return entry


def pdb_ids_for(accession: str, limit: int = 5) -> list[str]:
    """Structures in the PDB for a UniProt accession, from the UniProt entry itself."""
    with httpx.Client() as client:
        data = _get(client, f"{UNIPROT}/{accession}.json").json()
    ids = [x["id"] for x in data.get("uniProtKBCrossReferences", [])
           if x.get("database") == "PDB"]
    return ids[:limit]


def fetch_structure(pdb_id: str) -> Path:
    """Download a PDB file. Cached."""
    pdb_id = pdb_id.upper()
    path = CACHE / f"{pdb_id}.pdb"
    if path.exists() and path.stat().st_size > 0:
        return path
    with httpx.Client() as client:
        r = _get(client, f"{RCSB_FILES}/{pdb_id}.pdb")
    path.write_bytes(r.content)
    return path


def resolve(spec: dict) -> dict:
    """Fill in sequence and structure for one target spec."""
    out = dict(spec)
    entry = uniprot_entry(spec["uniprot"])
    out["sequence"] = entry["sequence"]
    out["length"] = entry["length"]
    out["mass_da"] = entry["mass_da"]

    pdb_id = spec.get("pdb_id")
    if not pdb_id:
        candidates = pdb_ids_for(spec["uniprot"])
        pdb_id = candidates[0] if candidates else None
        out["pdb_id_source"] = "uniprot cross-reference" if pdb_id else "none found"
    else:
        out["pdb_id_source"] = "specified"

    out["pdb_id"] = pdb_id
    if pdb_id:
        try:
            out["pdb_path"] = str(fetch_structure(pdb_id))
        except Exception as exc:  # noqa: BLE001
            out["pdb_path"] = None
            out["pdb_error"] = f"{type(exc).__name__}: {exc}"
    else:
        out["pdb_path"] = None
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("accession", nargs="?")
    ap.add_argument("--pdb")
    ap.add_argument("--demo", action="store_true")
    args = ap.parse_args()

    if args.pdb:
        print(fetch_structure(args.pdb))
        return 0

    if args.demo:
        resolved = {}
        for key, spec in {**DEMO_TARGETS, **DEMO_INTERFERENTS}.items():
            try:
                r = resolve(spec)
            except Exception as exc:  # noqa: BLE001
                print(f"  {key:<7} FAILED {type(exc).__name__}: {exc}")
                continue
            resolved[key] = r
            size = Path(r["pdb_path"]).stat().st_size if r.get("pdb_path") else 0
            print(f"  {key:<7} {r['uniprot']}  len={r['length']:<5} "
                  f"pdb={r['pdb_id'] or '-':<6} ({r['pdb_id_source']}) "
                  f"{size // 1024}KB")
        (ROOT / "data" / "targets" / "resolved.json").write_text(
            json.dumps(resolved, indent=2))
        print(f"\nwritten to {ROOT / 'data' / 'targets' / 'resolved.json'}")
        return 0

    if not args.accession:
        ap.error("give a UniProt accession, or --pdb ID, or --demo")

    entry = uniprot_entry(args.accession)
    print(json.dumps({k: v for k, v in entry.items() if k != "sequence"}, indent=2))
    print(f"sequence ({entry['length']} aa): {entry['sequence'][:80]}...")
    print("PDB entries:", pdb_ids_for(args.accession))
    return 0


if __name__ == "__main__":
    sys.exit(main())
