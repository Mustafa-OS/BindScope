"""Score one binder against its target and every interferent, on Boltz-2.

This is the measurement that makes the project a biosensor tool rather than a
binder designer: a binder that grips the target AND the things sitting next to it
in serum is useless.

Submits one Boltz-2 complex job per pair:
    binder x target
    binder x interferent_1 ... interferent_n

Then collects `iptm` for each and writes a selectivity table.

Run:
    python scripts/selectivity_panel.py --panel data/panels/crp.json --submit
    python scripts/selectivity_panel.py --panel data/panels/crp.json --collect

Settings are the ones verified against the live API on 14 Nov - see
docs/tamarind-notes.md. In particular useMSA is False, because MSA-on jobs queue
for about half an hour and a designed binder has no alignment to find anyway.
"""

import argparse
import csv
import io
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

from tamarind import Tamarind, TamarindError  # noqa: E402

TARGETS = ROOT / "data" / "targets"
RUNS = ROOT / "data" / "runs"
PANELS = ROOT / "data" / "panels"

THREE_TO_ONE = {
    "ALA": "A", "ARG": "R", "ASN": "N", "ASP": "D", "CYS": "C",
    "GLN": "Q", "GLU": "E", "GLY": "G", "HIS": "H", "ILE": "I",
    "LEU": "L", "LYS": "K", "MET": "M", "PHE": "F", "PRO": "P",
    "SER": "S", "THR": "T", "TRP": "W", "TYR": "Y", "VAL": "V",
    "MSE": "M",
}


def seq_from_pdb(path: Path) -> str:
    out = []
    for line in path.read_text().splitlines():
        if line.startswith("ATOM") and line[12:16].strip() == "CA":
            out.append(THREE_TO_ONE.get(line[17:20].strip(), "X"))
    return "".join(out)


def seq_from_uniprot_json(path: Path) -> str:
    d = json.loads(path.read_text())
    seq = d.get("sequence")
    if isinstance(seq, str):
        return seq
    if isinstance(seq, dict):  # full UniProt REST shape
        return seq.get("value", "")
    raise ValueError(f"No sequence in {path}")


def resolve_sequence(spec: dict) -> str:
    """A panel entry names either a pdb file, a uniprot json, or a literal sequence."""
    if spec.get("sequence"):
        return spec["sequence"]
    if spec.get("pdb"):
        return seq_from_pdb(TARGETS / spec["pdb"])
    if spec.get("uniprot_json"):
        return seq_from_uniprot_json(TARGETS / spec["uniprot_json"])
    raise ValueError(f"Cannot resolve a sequence for {spec}")


# Straight from Tamarind's own catalogue (https://app.tamarind.bio/tools.json),
# not from guesswork. Both tools reject a job that breaks these, and a rejected
# job still costs a round trip - so check before submitting, not after.
#
#   boltz     alphabet ACDEFGHIKLMNPQRSTVWYX:   maxLength 2900
#   alphafold alphabet ACDEFGHIKLMNPQRSTVWYX:   maxLength 5000
#
# The catalogue note on Boltz is worth repeating: "Boltz currently can't predict
# complexes above ~2,900 residues. Trim chains to the domains involved in the
# interaction."
BOLTZ_MAX_RESIDUES = 2900
ALPHAFOLD_MAX_RESIDUES = 5000
AA_ALPHABET = set("ACDEFGHIKLMNPQRSTVWYX")


class SequenceTooLong(ValueError):
    """The complex is longer than the predictor accepts."""


def check_complex(binder: str, partner: str, limit: int, tool: str) -> str:
    """Validate a two-chain complex and return the joined sequence.

    Raises rather than submitting, because a job that fails validation on
    Tamarind still costs time and a failed job can still bill compute.
    """
    binder = (binder or "").strip().upper()
    partner = (partner or "").strip().upper()
    if not binder or not partner:
        raise ValueError(f"{tool}: need both a binder and a partner sequence")

    # UniProt sequences legitimately carry U (selenocysteine) and the ambiguity
    # codes B, Z and O, none of which these models accept. X is the documented
    # placeholder, so map the rest onto it rather than failing a real protein.
    def clean(seq: str) -> str:
        return "".join(c if c in AA_ALPHABET else "X" for c in seq)

    swapped = sum(1 for c in binder + partner if c not in AA_ALPHABET)
    binder, partner = clean(binder), clean(partner)
    if swapped:
        print(f"    note: {swapped} non-standard residue(s) replaced with X "
              f"for {tool}")

    total = len(binder) + len(partner)
    if total > limit:
        raise SequenceTooLong(
            f"{tool}: complex is {total} residues ({len(binder)} binder + "
            f"{len(partner)} partner) and the limit is {limit}. Trim the "
            f"partner to the domain involved in the interaction."
        )
    return f"{binder}:{partner}"


def complex_settings(binder: str, partner: str) -> dict:
    """Verified working Boltz-2 settings for a two-chain complex.

    Chains are lettered in the order they appear, so binder=A, partner=B.
    """
    sequence = check_complex(binder, partner, BOLTZ_MAX_RESIDUES, "boltz")
    return {
        "inputFormat": "sequence",
        "sequence": sequence,
        "useMSA": False,
        "numSamples": 1,
        "runIpsae": True,
        "ipsaeInterface": True,
        "targetChains": "B",
    }


def pair_jobs(panel: dict) -> list[dict]:
    """Every (binder, partner) pair this panel needs scored."""
    binder = panel["binder"]["sequence"]
    stem = panel["name"]
    jobs = [
        {
            "job": f"{stem}-vs-target",
            "role": "target",
            "label": panel["target"]["name"],
            "partner": resolve_sequence(panel["target"]),
        }
    ]
    for i, inter in enumerate(panel["interferents"], start=1):
        jobs.append(
            {
                "job": f"{stem}-vs-int{i}",
                "role": "interferent",
                "label": inter["name"],
                "partner": resolve_sequence(inter),
            }
        )
    for j in jobs:
        j["settings"] = complex_settings(binder, j["partner"])
    return jobs


def submit(panel: dict) -> int:
    client = Tamarind()
    jobs = pair_jobs(panel)
    binder_len = len(panel["binder"]["sequence"])
    print(f"Panel {panel['name']}: binder {binder_len} aa, {len(jobs)} pairs")
    failures = 0
    for j in jobs:
        check = client.validate("boltz", j["settings"], job_name=j["job"])
        if not check.get("valid"):
            print(f"  {j['job']:28} REJECTED  {check.get('error')}")
            failures += 1
            continue
        try:
            client.submit_job(j["job"], "boltz", j["settings"])
        except TamarindError as e:
            print(f"  {j['job']:28} FAILED    {e}")
            failures += 1
            continue
        print(f"  {j['job']:28} submitted  vs {j['label']} ({len(j['partner'])} aa)")
    return failures


def _iptm_from_zip(path: Path) -> dict:
    with zipfile.ZipFile(path) as z:
        if "metrics.csv" not in z.namelist():
            return {}
        rows = list(csv.DictReader(io.StringIO(z.read("metrics.csv").decode())))
        if not rows:
            return {}
        r = rows[0]
        keep = ("iptm", "protein_iptm", "ptm", "complex_plddt", "confidence_score",
                "ipSAE_AB", "ipSAE_BA", "pDockQ_AB", "pDockQ2_AB")
        return {k: float(r[k]) for k in keep if k in r and r[k] not in ("", None)}


def collect(panel: dict) -> int:
    client = Tamarind()
    jobs = pair_jobs(panel)
    RUNS.mkdir(parents=True, exist_ok=True)
    results = []
    for j in jobs:
        row = client.job_row(j["job"])
        state = (row or {}).get("JobStatus", "missing")
        if str(state).lower() not in client.DONE:
            print(f"  {j['job']:28} {state}")
            results.append({"label": j["label"], "role": j["role"], "status": state})
            continue
        zip_path = RUNS / f"{j['job']}.zip"
        if not zip_path.exists():
            client.download_results(j["job"], str(zip_path))
        scores = _iptm_from_zip(zip_path)
        print(f"  {j['job']:28} Complete  iptm={scores.get('iptm')}")
        results.append(
            {"label": j["label"], "role": j["role"], "status": "Complete", **scores}
        )

    done = [r for r in results if r.get("status") == "Complete" and "iptm" in r]
    table = {"panel": panel["name"], "binder": panel["binder"].get("design_id"),
             "results": results}
    if len(done) == len(results):
        target = next(r for r in done if r["role"] == "target")
        worst = max((r["iptm"] for r in done if r["role"] == "interferent"), default=0.0)
        table["target_iptm"] = target["iptm"]
        table["worst_interferent_iptm"] = worst
        table["selectivity_margin"] = round(target["iptm"] - worst, 4)
        table["selective"] = bool(target["iptm"] >= 0.7 and worst <= 0.5)
        print(f"\n  target iptm            {target['iptm']:.3f}")
        print(f"  worst interferent iptm {worst:.3f}")
        print(f"  selectivity margin     {table['selectivity_margin']:.3f}")
        print(f"  selective              {table['selective']}")

    out = RUNS / f"{panel['name']}-selectivity.json"
    out.write_text(json.dumps(table, indent=2))
    print(f"\n  wrote {out}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--panel", required=True, help="path to a panel json")
    ap.add_argument("--submit", action="store_true")
    ap.add_argument("--collect", action="store_true")
    args = ap.parse_args()

    panel = json.loads(Path(args.panel).read_text())
    if args.submit:
        return 1 if submit(panel) else 0
    if args.collect:
        return collect(panel)
    print("Pass --submit or --collect")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
