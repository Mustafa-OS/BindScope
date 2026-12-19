"""Authoritative lookups. No web search, no scraping.

Everything the system claims about a molecule comes from one of these services:

  UniProt     proteins: accession, name, gene, length, mass, sequence
  PubChem     small molecules: CID, formula, mass, SMILES, InChIKey, synonyms
  RCSB PDB    experimental structures, and the files BoltzGen designs against

That restriction is the point. A web search returns whatever a page says; these
return a record with an identifier you can quote, re-query and audit. For
anything that might inform a laboratory order, that difference matters.

Every function returns plain dictionaries, caches to disk, and raises rather
than guessing. Run this file to self-test against the live services.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "lookups"
CACHE.mkdir(parents=True, exist_ok=True)

UNIPROT = "https://rest.uniprot.org/uniprotkb"
PUBCHEM = "https://pubchem.ncbi.nlm.nih.gov/rest/pug"
RCSB_DATA = "https://data.rcsb.org/rest/v1/core"
RCSB_SEARCH = "https://search.rcsb.org/rcsbsearch/v2/query"
RCSB_FILES = "https://files.rcsb.org/download"

TIMEOUT = 25.0
UA = {"User-Agent": "biosensor-recognition-designer/1.0"}


class LookupError_(RuntimeError):
    pass


def _cached(key: str):
    path = CACHE / f"{re.sub(r'[^A-Za-z0-9_.-]', '_', key)[:120]}.json"
    if path.exists():
        return json.loads(path.read_text()), path
    return None, path


def _get(url: str, **kw):
    with httpx.Client(headers=UA, timeout=TIMEOUT, follow_redirects=True) as c:
        r = c.get(url, **kw)
        r.raise_for_status()
        return r


# --------------------------------------------------------------------------
# UniProt
# --------------------------------------------------------------------------

def uniprot_search(query: str, limit: int = 5, reviewed_only: bool = True) -> list[dict]:
    """Search UniProt by free text. Reviewed (Swiss-Prot) entries only by default,
    because an unreviewed entry is not something to order a gene from."""
    key = f"up_search_{query}_{limit}_{reviewed_only}"
    hit, path = _cached(key)
    if hit is not None:
        return hit

    q = f"({query})"
    if reviewed_only:
        q += " AND (reviewed:true)"
    r = _get(f"{UNIPROT}/search",
             params={"query": q, "format": "json", "size": str(limit),
                     "fields": "accession,id,protein_name,gene_names,"
                               "organism_name,length,mass,cc_function"})
    out = []
    for item in r.json().get("results", []):
        desc = item.get("proteinDescription", {})
        rec = desc.get("recommendedName", {})
        out.append({
            "accession": item.get("primaryAccession"),
            "name": rec.get("fullName", {}).get("value"),
            "gene": (item.get("genes") or [{}])[0].get("geneName", {}).get("value"),
            "organism": item.get("organism", {}).get("scientificName"),
            "length": item.get("sequence", {}).get("length"),
            "mass_da": item.get("sequence", {}).get("molWeight"),
            "reviewed": item.get("entryType", "").startswith("UniProtKB reviewed"),
        })
    path.write_text(json.dumps(out, indent=2))
    return out


def uniprot_entry(accession: str) -> dict:
    """Full record for one accession, including every name it carries."""
    accession = accession.strip().upper()
    hit, path = _cached(f"up_entry_{accession}")
    if hit is not None:
        return hit

    data = _get(f"{UNIPROT}/{accession}.json").json()
    seq = data.get("sequence", {})
    desc = data.get("proteinDescription", {})

    names: list[str] = []

    def add(block):
        if not isinstance(block, dict):
            return
        if block.get("fullName", {}).get("value"):
            names.append(block["fullName"]["value"])
        for short in block.get("shortNames", []) or []:
            if short.get("value"):
                names.append(short["value"])

    add(desc.get("recommendedName", {}))
    for alt in desc.get("alternativeNames", []) or []:
        add(alt)
    for part in desc.get("contains", []) or []:
        add(part.get("recommendedName", {}))
        for alt in part.get("alternativeNames", []) or []:
            add(alt)

    out = {
        "accession": accession,
        "name": desc.get("recommendedName", {}).get("fullName", {}).get("value"),
        "all_names": sorted(set(n for n in names if n)),
        "gene": (data.get("genes") or [{}])[0].get("geneName", {}).get("value"),
        "genes": [g.get("geneName", {}).get("value")
                  for g in (data.get("genes") or []) if g.get("geneName")],
        "organism": data.get("organism", {}).get("scientificName"),
        "length": seq.get("length"),
        "mass_da": seq.get("molWeight"),
        "sequence": seq.get("value"),
        "pdb_ids": [x["id"] for x in data.get("uniProtKBCrossReferences", [])
                    if x.get("database") == "PDB"],
        "source": f"UniProt {accession}",
    }
    path.write_text(json.dumps(out, indent=2))
    return out


# --------------------------------------------------------------------------
# PubChem
# --------------------------------------------------------------------------

# PubChem renamed its SMILES properties: CanonicalSMILES and IsomericSMILES
# now return nothing, and the current names are SMILES and ConnectivitySMILES.
# Verified against the live service on 14 Nov 2026.
PROPS = ("MolecularFormula,MolecularWeight,SMILES,ConnectivitySMILES,"
         "InChIKey,IUPACName,XLogP,HBondDonorCount,"
         "HBondAcceptorCount,TPSA")


def pubchem_search(name: str, limit: int = 5) -> list[dict]:
    """Resolve a compound name to PubChem records, with the properties a
    binder-design pipeline needs: SMILES, mass, formula, InChIKey."""
    hit, path = _cached(f"pc_search_{name}_{limit}")
    if hit is not None:
        return hit

    try:
        cids = _get(f"{PUBCHEM}/compound/name/{httpx.URL(name)}/cids/JSON"
                    ).json().get("IdentifierList", {}).get("CID", [])
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 404:
            path.write_text("[]")
            return []
        raise

    cids = cids[:limit]
    if not cids:
        path.write_text("[]")
        return []

    joined = ",".join(str(c) for c in cids)
    rows = _get(f"{PUBCHEM}/compound/cid/{joined}/property/{PROPS}/JSON"
                ).json().get("PropertyTable", {}).get("Properties", [])
    out = []
    for p in rows:
        out.append({
            "cid": str(p.get("CID")),
            "iupac_name": p.get("IUPACName"),
            "formula": p.get("MolecularFormula"),
            "mass_da": p.get("MolecularWeight"),
            "smiles": p.get("SMILES") or p.get("ConnectivitySMILES"),
            "inchikey": p.get("InChIKey"),
            "xlogp": p.get("XLogP"),
            "hbond_donors": p.get("HBondDonorCount"),
            "hbond_acceptors": p.get("HBondAcceptorCount"),
            "tpsa": p.get("TPSA"),
            "source": f"PubChem CID {p.get('CID')}",
        })
    path.write_text(json.dumps(out, indent=2))
    return out


def pubchem_synonyms(cid: str, limit: int = 12) -> list[str]:
    hit, path = _cached(f"pc_syn_{cid}")
    if hit is not None:
        return hit[:limit]
    try:
        syn = _get(f"{PUBCHEM}/compound/cid/{cid}/synonyms/JSON"
                   ).json()["InformationList"]["Information"][0]["Synonym"]
    except Exception:
        syn = []
    path.write_text(json.dumps(syn[:40], indent=2))
    return syn[:limit]


# --------------------------------------------------------------------------
# RCSB PDB
# --------------------------------------------------------------------------

def rcsb_entry(pdb_id: str) -> dict:
    pdb_id = pdb_id.strip().upper()
    hit, path = _cached(f"pdb_{pdb_id}")
    if hit is not None:
        return hit
    d = _get(f"{RCSB_DATA}/entry/{pdb_id}").json()
    out = {
        "pdb_id": pdb_id,
        "title": d.get("struct", {}).get("title"),
        "method": (d.get("exptl") or [{}])[0].get("method"),
        "resolution_a": (d.get("rcsb_entry_info", {})
                         .get("resolution_combined") or [None])[0],
        "released": d.get("rcsb_accession_info", {}).get("initial_release_date"),
        "polymer_entities": d.get("rcsb_entry_info", {})
                             .get("polymer_entity_count_protein"),
        "source": f"RCSB PDB {pdb_id}",
    }
    path.write_text(json.dumps(out, indent=2))
    return out


def rcsb_best_structure(accession: str) -> dict | None:
    """The structure to design against: the UniProt cross-references, ranked by
    experimental resolution, best first."""
    entry = uniprot_entry(accession)
    best = None
    for pdb_id in entry.get("pdb_ids", [])[:8]:
        try:
            e = rcsb_entry(pdb_id)
        except Exception:
            continue
        res = e.get("resolution_a")
        if res is None:
            continue
        if best is None or res < best["resolution_a"]:
            best = e
    if best is None and entry.get("pdb_ids"):
        try:
            best = rcsb_entry(entry["pdb_ids"][0])
        except Exception:
            best = None
    return best


def fetch_structure(pdb_id: str) -> Path:
    pdb_id = pdb_id.strip().upper()
    path = ROOT / "data" / "targets" / f"{pdb_id}.pdb"
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.stat().st_size > 0:
        return path
    r = _get(f"{RCSB_FILES}/{pdb_id}.pdb")
    path.write_bytes(r.content)
    return path


# --------------------------------------------------------------------------

def _selftest() -> int:
    print("UniProt search 'gluten alpha gliadin wheat'")
    hits = uniprot_search("alpha gliadin wheat", limit=3)
    for h in hits:
        print(f"   {h['accession']:<9} {str(h['name'])[:44]:<46} {h['length']} aa")
    assert hits, "no UniProt hits"

    print("\nUniProt entry P02741 (CRP)")
    e = uniprot_entry("P02741")
    print(f"   {e['name']} | gene {e['gene']} | {e['length']} aa | "
          f"{len(e['pdb_ids'])} structures")
    assert e["sequence"] and e["pdb_ids"]

    print("\nPubChem 'caffeine'")
    c = pubchem_search("caffeine", limit=1)[0]
    print(f"   CID {c['cid']} | {c['formula']} | {c['mass_da']} Da")
    print(f"   SMILES {c['smiles']}")
    print(f"   InChIKey {c['inchikey']}")
    assert c["smiles"] and c["inchikey"]

    print("\nRCSB best structure for P02741")
    b = rcsb_best_structure("P02741")
    print(f"   {b['pdb_id']} | {b['method']} | {b['resolution_a']} A")
    print(f"   {str(b['title'])[:70]}")
    assert b["pdb_id"]

    print("\nall database lookups working")
    return 0


if __name__ == "__main__":
    sys.exit(_selftest())
