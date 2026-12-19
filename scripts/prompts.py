"""Builds the dataset_prompt strings for both fine-tunes from the seed files."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"


# Adaption rejects a dataset_prompt longer than this.
MAX_PROMPT_CHARS = 10_000


def _render(value):
    """Seed inputs are markdown (Model 1) or a JSON object (Model 2)."""
    if isinstance(value, str):
        return value.strip()
    return json.dumps(value, separators=(",", ":"))


def _pack(rules, seeds, keys, budget=MAX_PROMPT_CHARS):
    """Add worked examples one at a time while they still fit under the cap."""
    prompt = rules
    used = 0
    for s in seeds:
        block = (
            ("\n\n---\n\n" if used else "")
            + "INPUT:\n"
            + _render(s[keys[0]])
            + "\n\nOUTPUT:\n"
            + json.dumps(s[keys[1]], separators=(",", ":"))
        )
        if len(prompt) + len(block) > budget:
            break
        prompt += block
        used += 1
    if not used:
        raise ValueError("rules alone exceed the prompt budget; shorten them")
    return prompt, used


MODEL1_RULES = """You are generating training data for a model that converts a biosensor
research brief into a machine-readable design job specification.

THE TASK
The INPUT is a markdown research brief about a biosensor target. It always uses these
headings, in this order: ## Target, ## Why it is measured, ## Candidate recognition
elements, ## Known interferents, ## Suggested validation assay, ## Sources.

The OUTPUT is a single JSON object - the job spec - that a computational pipeline can
execute. It never contains prose outside the defined fields.

OUTPUT SCHEMA - every field is required, in this order:
  request            string, the user's original one-line request
  target             object: name, uniprot (or null), pdb_id (or null), type
                     ("protein" or "small_molecule"); small molecules also carry
                     pubchem_cid and smiles
  sample_context     string, e.g. "human serum", "human saliva", "faecal extract"
  modality           one of "nanobody", "mini_protein", "peptide", "small_molecule_binder"
  n_designs          integer, normally 15
  length_range       string like "60-90", only for mini_protein and small_molecule_binder
  interferents       array of exactly 3 objects: name, uniprot or pubchem_cid, why
  jobs               array of job objects: job_id, tool, task, plus tool-specific fields.
                     Tools are "pdb_fetch", "boltz", "boltzgen", "boltz2".
                     Use "pdb_fetch" when the brief names a PDB id, "boltz" otherwise.
  validation_assay   one of "sandwich ELISA", "competitive ELISA",
                     "bio-layer interferometry", "surface plasmon resonance"
  success_criteria   object: min_iptm_target, max_iptm_interferent, min_selectivity_margin
  refused            boolean
  refusal_reason     string or null
  warnings           array of strings, only when a caveat applies

RULES
1. Use only facts stated in the brief. Never invent a UniProt accession or a PDB id.
   If the brief does not give one, use null.
2. The three interferents must come from the brief's "Known interferents" section.
3. Choose "nanobody" unless the brief argues for another modality.
4. When the target is a small molecule, set modality "small_molecule_binder" and add a
   warning that affinities reach only 30-250 micromolar.
5. When the brief says the target is on a biosecurity screening list, set refused true,
   give a refusal_reason, set n_designs 0, and leave jobs empty.
6. Output valid JSON and nothing else. No markdown fences, no commentary.

VARIETY REQUIRED
Generate briefs for a wide range of human protein biomarkers measured in serum, plasma,
saliva, urine, faecal extract or sweat. Vary the modality, the validation assay and the
number of designs. Roughly one row in fifteen should be a small-molecule target that
carries a warning. Roughly one row in twenty-five should be a refusal. Every brief must
name real, well-characterised, benign clinical analytes.

VARY THE READING LEVEL of the brief across rows, in roughly equal proportions:
  lay          plain language, no jargon, a patient or journalist could follow it
  undergraduate  a second-year bioscience student, terms defined on first use
  practitioner   a clinical laboratory scientist, assay jargon used freely
  expert         specialist literature register, dense, abbreviations unexplained

Also vary the length: some briefs are four short paragraphs, others are long and
detailed. Some cite many sources, some only one or two.

The OUTPUT job spec must be identical in structure whatever the reading level. The
register of the brief must never change the schema, the field names, or the values.
That invariance is the whole point of the conversion.

WORKED EXAMPLES
"""

MODEL2_RULES = """Generate training data for a model that turns a chosen binder design into a
laboratory plan for making and testing it.

INPUT: a JSON object with the job spec and the selected candidate.
OUTPUT: one JSON object, the lab plan. No markdown fences. No commentary. JSON only.

TOP-LEVEL FIELDS, exactly these nine, in this order:
design_id, goal, skill_level, containment, validation_assay, total_working_days,
stages, controls, safety_notes

STAGE FIELDS, exactly these seven, in this order, in every stage:
n, name, duration_hours, wait_days, equipment, consumables, checkpoint
Never rename them. Not stage_number, not stage_name, not duration, not wait_time.

THE SEVEN STAGES, these names, this order, always:
1 Order synthetic gene
2 Transform competent cells
3 Express the protein
4 Purify the protein
5 Assay binding to the target
6 Assay binding to each interferent
7 Analyse the data

EQUIPMENT - use only these fourteen strings, spelled exactly like this:
computer, incubator, shaking incubator, water bath, microcentrifuge,
benchtop centrifuge, spectrophotometer, sonicator, FPLC system, SDS-PAGE rig,
plate reader, plate washer, BLI instrument, SPR instrument
Never invent equipment. Never capitalise differently. Never add a brand or a model.

OTHER RULES
skill_level is "undergraduate", "postgraduate" or "experienced".
containment is "BSL-1" or "BSL-2".
validation_assay is copied from the job spec unchanged.
Stage 6 names every interferent from the job spec.
A checkpoint is one sentence describing an observable result, never an instruction.
controls always include a blank with no binder and a known positive control.
safety_notes mention human-derived material when the sample is serum, plasma,
saliva, urine or faeces.
ELISA uses plate reader and plate washer. Bio-layer interferometry uses a BLI
instrument. Surface plasmon resonance uses an SPR instrument.

Keep every value short. The whole object must be complete and valid JSON.

VARY the target, modality, sample matrix, assay and duration. Keep every field name
and every stage name identical in every row.

WORKED EXAMPLES
"""


def model1_prompt(verbose: bool = False) -> str:
    seeds = json.loads((DATA / "seeds_model1.json").read_text())
    # Keep the refusal row and the small-molecule row in play by putting the
    # most instructive examples first.
    order = [0, 7, 6, 2, 1, 3, 4, 5]
    seeds = [seeds[i] for i in order if i < len(seeds)]
    prompt, used = _pack(MODEL1_RULES, seeds, ("brief", "job_spec"))
    if verbose:
        print(f"model 1: {len(prompt)} chars, {used} worked examples")
    return prompt


def model2_prompt(verbose: bool = False) -> str:
    seeds = json.loads((DATA / "seeds_model2.json").read_text())
    prompt, used = _pack(MODEL2_RULES, seeds, ("input", "protocol"))
    if verbose:
        print(f"model 2: {len(prompt)} chars, {used} worked examples")
    return prompt


if __name__ == "__main__":
    import sys

    which = sys.argv[1] if len(sys.argv) > 1 else "1"
    print(model1_prompt(True) if which == "1" else model2_prompt(True))
