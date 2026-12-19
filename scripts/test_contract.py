"""Contract test: does Model 1's output actually drive BoltzGen?

This is the seam where a fine-tune hands work to a scientific tool, so it gets its
own test. Every real job_spec the pipeline has produced is turned into BoltzGen
settings and sent to Tamarind's /validate-job endpoint, which costs no compute.

    python scripts/test_contract.py
"""

import glob
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

import pipeline  # noqa: E402
import tamarind_runner as runner  # noqa: E402
import verify  # noqa: E402
from tamarind import Tamarind, TamarindError  # noqa: E402


def specs_from_runs():
    for path in sorted(glob.glob(str(ROOT / "data" / "runs" / "*.json")),
                       key=os.path.getmtime, reverse=True):
        data = json.loads(Path(path).read_text())
        spec = data.get("job_spec")
        if spec and not spec.get("refused"):
            yield Path(path).stem, spec


SYNTHETIC = {
    "mini_protein": {
        "target": {"name": "interleukin-6", "uniprot": "P05231",
                   "pdb_id": "1ALU", "type": "protein"},
        "modality": "mini_protein", "n_designs": 15, "length_range": "60-90",
        "interferents": [], "validation_assay": "sandwich ELISA",
        "success_criteria": {}, "refused": False,
    },
    "peptide_no_length": {
        "target": {"name": "procalcitonin", "uniprot": "P01258", "type": "protein"},
        "modality": "peptide", "n_designs": 15,
        "interferents": [], "validation_assay": "sandwich ELISA",
        "success_criteria": {}, "refused": False,
    },
    # The repair layer should rewrite "aptamer" to a modality BoltzGen can build,
    # so this must come out VALID. If it ever rejects, the repair layer regressed.
    "bad_modality_repaired": {
        "target": {"name": "CRP", "uniprot": "P02741", "pdb_id": "1B09",
                   "type": "protein"},
        "modality": "aptamer", "n_designs": 15,
        "interferents": [], "validation_assay": "sandwich ELISA",
        "success_criteria": {}, "refused": False,
    },
    "small_molecule": {
        "target": {"name": "cortisol", "type": "small_molecule",
                   "pubchem_cid": "5754",
                   "smiles": "C[C@]12CC[C@H]3[C@@H](CCC4=CC(=O)CC[C@]34C)"
                             "[C@@H]1CC[C@]2(O)C(=O)CO"},
        "modality": "small_molecule_binder", "n_designs": 15,
        "length_range": "100-150",
        "interferents": [], "validation_assay": "competitive ELISA",
        "success_criteria": {}, "refused": False,
    },
}


def check(label, spec, client, expect_ok=True):
    try:
        spec, _ = pipeline.normalise_job_spec(spec)
        spec, _ = verify.verify_spec(spec)
        name, settings = runner.build_design_settings(spec, 100, 10)
    except TamarindError as exc:
        verdict = "ok (rejected as expected)" if not expect_ok else f"BUILD FAILED: {exc}"
        print(f"  {label:<28} {verdict}")
        return not expect_ok
    except Exception as exc:  # noqa: BLE001
        print(f"  {label:<28} BUILD ERROR {type(exc).__name__}: {exc}")
        return False

    sent = {k: (f"<{len(v)} chars>" if k == "targetFile" else v)
            for k, v in settings.items()}
    result = client.validate("boltzgen", settings, job_name=f"contract-{label}"[:60])
    ok = bool(result.get("valid"))
    print(f"  {label:<28} {'VALID  ' if ok else 'INVALID'} {sent}")
    if not ok:
        print(f"      {result.get('error')}")
    return ok


def main():
    client = Tamarind()
    passed = failed = 0

    print("Real job specs produced by Model 1:")
    seen = set()
    for run_id, spec in specs_from_runs():
        key = (spec.get("target") or {}).get("uniprot")
        if key in seen:
            continue
        seen.add(key)
        label = f"{run_id[:8]} {(spec.get('target') or {}).get('name','')[:14]}"
        if check(label, spec, client):
            passed += 1
        else:
            failed += 1

    print("\nSynthetic cases the model could emit:")
    for label, spec in SYNTHETIC.items():
        expect_ok = True
        if check(label, spec, client, expect_ok=expect_ok):
            passed += 1
        else:
            failed += 1

    print(f"\n{passed} passed, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
