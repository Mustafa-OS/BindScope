"""Submit one BoltzGen design job and one Boltz structure job, on a real target.

This is the proving run: it confirms both tools accept our settings and tells us
how long each actually takes, which the pipeline's timing depends on.

Run:  python scripts/fetch_structure.py 1B09 --chain A
      python scripts/run_examples.py
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

from tamarind import Tamarind, TamarindError  # noqa: E402

TARGET_PDB = ROOT / "data" / "targets" / "1B09_A.pdb"

THREE_TO_ONE = {
    "ALA": "A", "ARG": "R", "ASN": "N", "ASP": "D", "CYS": "C",
    "GLN": "Q", "GLU": "E", "GLY": "G", "HIS": "H", "ILE": "I",
    "LEU": "L", "LYS": "K", "MET": "M", "PHE": "F", "PRO": "P",
    "SER": "S", "THR": "T", "TRP": "W", "TYR": "Y", "VAL": "V",
    "MSE": "M", "SEC": "U", "PYL": "O",
}


def sequence_from_pdb(path: Path) -> str:
    """One-letter sequence from CA atoms, in file order."""
    seq = []
    for line in path.read_text().splitlines():
        if line.startswith("ATOM") and line[12:16].strip() == "CA":
            seq.append(THREE_TO_ONE.get(line[17:20].strip(), "X"))
    return "".join(seq)


def submit(client: Tamarind, name: str, tool: str, settings: dict) -> bool:
    print(f"\n--- {name} ({tool}) ---")
    try:
        check = client.validate(tool, settings, job_name=name)
    except TamarindError as e:
        print(f"  validate failed: {e}")
        return False
    if not check.get("valid"):
        print(f"  settings rejected: {check.get('error')}")
        return False
    print("  settings valid")
    try:
        ack = client.submit_job(name, tool, settings)
    except TamarindError as e:
        print(f"  submit failed: {e}")
        return False
    print(f"  submitted: {ack.strip()[:120]}")
    return True


def main() -> int:
    if not TARGET_PDB.exists():
        print(f"Missing {TARGET_PDB}. Run scripts/fetch_structure.py 1B09 --chain A")
        return 1

    client = Tamarind()
    pdb_text = TARGET_PDB.read_text()
    target_seq = sequence_from_pdb(TARGET_PDB)
    print(f"Target: CRP chain A, {len(target_seq)} residues")

    ok_a = submit(
        client,
        "crp-nanobody-design-1",
        "boltzgen",
        {
            "binderType": "de-novo-nanobody",
            "targetFile": pdb_text,
            "numDesigns": 15,  # BoltzGen's own success rates assume 15
        },
    )

    ok_b = submit(
        client,
        "crp-boltz-structure-1",
        "boltz",
        {
            "inputFormat": "sequence",
            "sequence": target_seq,
            "numSamples": 1,
            # MSA on leaves the job queued forever - see docs/tamarind-notes.md
            "useMSA": False,
        },
    )

    print("\nBoth submitted." if (ok_a and ok_b) else "\nSomething did not submit.")
    print("Watch them with:")
    print("  python scripts/watch_job.py crp-nanobody-design-1 30")
    print("  python scripts/watch_job.py crp-boltz-structure-1 30")
    return 0 if (ok_a and ok_b) else 1


if __name__ == "__main__":
    raise SystemExit(main())
