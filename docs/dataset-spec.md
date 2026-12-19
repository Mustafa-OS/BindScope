# Lab-plan dataset spec

What to build, exactly. Written 15 November 2026 after auditing the current
1,500-row set, which is why there is a list of mistakes at the bottom — they are
all mistakes the existing data actually makes.

Run `python scripts/check_dataset.py yourfile.csv` before uploading. It checks
everything on this page and prints the first failure per row.

---

## What the model does

One job: **convert**. In goes a job spec plus the one candidate the scientist
picked. Out comes a seven-stage plan for making that binder and testing whether
it is selective.

It does no biology. Every fact in the product — accessions, structures,
resolutions, iPTM scores, selectivity margins — comes from UniProt, the RCSB and
Boltz at runtime. The model never supplies a fact, only a shape. That is why
synthetic data is legitimate here, and why the format rules below matter more
than the prose does.

## File format

CSV, two columns, both holding a JSON **string**:

```
enhanced_prompt,enhanced_completion
```

Nothing else. No id column, no split column.

---

## INPUT — `enhanced_prompt`

```json
{
  "job_spec": {
    "target": {
      "name": "C-reactive protein",
      "uniprot": "P02741",
      "type": "protein"
    },
    "sample_context": "human serum",
    "modality": "nanobody",
    "validation_assay": "sandwich ELISA",
    "interferents": [
      { "name": "serum albumin" },
      { "name": "immunoglobulin G" },
      { "name": "serum amyloid A" }
    ]
  },
  "candidate": {
    "design_id": "D07",
    "modality": "nanobody",
    "length": 124,
    "target_iptm": 0.84,
    "selectivity_margin": 0.42,
    "flags": ["high_confidence", "selective"]
  }
}
```

### Hard rules on the input

| Field | Rule |
| --- | --- |
| `target.uniprot` | A real accession. Never `null`, never `"N/A"`. **Proteins only.** |
| `target.type` | Always `"protein"`. |
| `modality` | Exactly one of `nanobody`, `mini_protein`, `peptide`. Nothing else. |
| `interferents` | Two or three, each a protein that is really present in that sample. |
| `candidate.modality` | Must equal `job_spec.modality`. |
| `target_iptm` | 0 to 1. |
| `selectivity_margin` | Target iPTM minus the worst interferent iPTM. May be negative. |

**Why only three modalities:** they are the only binder types BoltzGen builds.

```python
BINDER_TYPE = {
    "nanobody":     "de-novo-nanobody",
    "mini_protein": "protein",
    "peptide":      "peptide",
}
```

scFv, affibody, DARPin, monobody, Fab and single-chain variable fragment are all
**small engineered protein scaffolds → write `mini_protein`**. Single-domain
antibody and VHH → write `nanobody`. Aptamers, molecularly imprinted polymers,
hydrogels and DNA-origami are not proteins → leave them out entirely.

---

## OUTPUT — `enhanced_completion`

Nine top-level fields, in this order, every time:

```
design_id, goal, skill_level, containment, validation_assay,
total_working_days, stages, controls, safety_notes
```

```json
{
  "design_id": "D07",
  "goal": "Express nanobody D07 and measure whether it binds C-reactive protein and not three serum interferents.",
  "skill_level": "undergraduate",
  "containment": "BSL-1",
  "validation_assay": "sandwich ELISA",
  "total_working_days": 12,
  "stages": [
    {
      "n": 1,
      "name": "Order synthetic gene",
      "duration_hours": 1,
      "wait_days": 7,
      "equipment": ["computer"],
      "consumables": ["synthetic gene for D07 in a bacterial expression vector"],
      "checkpoint": "The vendor confirms the ordered sequence matches design D07."
    },
    {
      "n": 2,
      "name": "Transform competent cells",
      "duration_hours": 2,
      "wait_days": 1,
      "equipment": ["water bath", "incubator", "microcentrifuge"],
      "consumables": ["competent E. coli", "LB agar plates", "kanamycin", "SOC medium"],
      "checkpoint": "Colonies grow on the selection plate and the no-DNA control plate is empty."
    },
    {
      "n": 3,
      "name": "Express the protein",
      "duration_hours": 6,
      "wait_days": 1,
      "equipment": ["shaking incubator", "spectrophotometer", "benchtop centrifuge"],
      "consumables": ["LB broth", "kanamycin", "IPTG"],
      "checkpoint": "OD600 reaches 0.6 to 0.8 before induction."
    },
    {
      "n": 4,
      "name": "Purify the protein",
      "duration_hours": 8,
      "wait_days": 0,
      "equipment": ["sonicator", "benchtop centrifuge", "SDS-PAGE rig"],
      "consumables": ["lysis buffer", "Ni-NTA resin", "elution buffer", "gels"],
      "checkpoint": "A single band of the expected size is visible on the gel."
    },
    {
      "n": 5,
      "name": "Assay binding to the target",
      "duration_hours": 5,
      "wait_days": 0,
      "equipment": ["plate reader", "plate washer"],
      "consumables": ["C-reactive protein", "coating buffer", "blocking buffer", "TMB substrate"],
      "checkpoint": "Signal rises with binder concentration and the blank stays at background."
    },
    {
      "n": 6,
      "name": "Assay binding to each interferent",
      "duration_hours": 6,
      "wait_days": 0,
      "equipment": ["plate reader", "plate washer"],
      "consumables": ["serum albumin", "immunoglobulin G", "serum amyloid A", "TMB substrate"],
      "checkpoint": "Signal for serum albumin, immunoglobulin G and serum amyloid A stays near background."
    },
    {
      "n": 7,
      "name": "Analyse the data",
      "duration_hours": 3,
      "wait_days": 0,
      "equipment": ["computer"],
      "consumables": [],
      "checkpoint": "The measured selectivity margin is recorded against the predicted 0.42."
    }
  ],
  "controls": [
    "blank well with no binder",
    "commercial anti-CRP antibody as positive control",
    "each interferent at physiological concentration",
    "coating buffer only"
  ],
  "safety_notes": [
    "Treat human serum and serum-derived proteins as potentially infectious.",
    "Wear gloves, a lab coat and eye protection."
  ]
}
```

### Hard rules on the output

**The seven stages are fixed.** These names, this order, always:

```
1 Order synthetic gene
2 Transform competent cells
3 Express the protein
4 Purify the protein
5 Assay binding to the target
6 Assay binding to each interferent
7 Analyse the data
```

**Stage fields are exactly these seven, in this order:**
`n, name, duration_hours, wait_days, equipment, consumables, checkpoint`.
Never `stage_number`, never `duration`, never `wait_time`.

**Equipment — only these fourteen strings, spelled exactly like this:**

```
computer, incubator, shaking incubator, water bath, microcentrifuge,
benchtop centrifuge, spectrophotometer, sonicator, FPLC system, SDS-PAGE rig,
plate reader, plate washer, BLI instrument, SPR instrument
```

No brands, no models, no different capitalisation, nothing invented. Consumables
are free text — that is where reagents go.

**Assay decides the instrument.** ELISA → plate reader and plate washer.
Bio-layer interferometry → BLI instrument. Surface plasmon resonance → SPR
instrument.

| Field | Rule |
| --- | --- |
| `design_id` | Copied from `candidate.design_id`. |
| `skill_level` | `undergraduate`, `postgraduate` or `experienced`. |
| `containment` | `BSL-1` or `BSL-2`. |
| `validation_assay` | Copied from the job spec, unchanged. |
| `total_working_days` | An integer, consistent with the stage durations. |
| `controls` | **A list.** Always includes a blank with no binder and a positive control. |
| `safety_notes` | **A list.** Mentions human-derived material when the sample is serum, plasma, saliva, urine or faeces. |
| `checkpoint` | One sentence describing an **observable result**, never an instruction. "Colonies grow on the plate", not "Check the plate". |
| Stage 6 | Names **every** interferent from the job spec. |

---

## Mistakes the current dataset makes — please don't repeat them

1. **186 different modality strings.** Only three are valid. Two thirds of the
   current rows specify a format BoltzGen cannot build, which is the leading
   suspect for the win rate sitting at 0.57 instead of 0.65.
2. **202 rows with no real accession** — `null`, `"N/A"`, or no field at all.
3. **The four seed protocols break their own equipment rule.** They use
   `pipettes`, `vortex mixer`, `gravity column` and `fume hood`, none of which
   is on the fourteen-item list. If the examples contradict the rules, the
   generator follows the examples. Fix the seeds first.
4. **`safety_notes` as a string instead of a list.** This crashed the interface
   once — the UI calls `.map` on it and a paragraph blanked the whole page.
5. **Plans too long.** Keep every value short. A long plan gets truncated
   mid-object and the row becomes unparseable JSON.
6. **Only four seeds.** Four examples anchored 1,500 rows, which is why it
   drifted. More seeds, more variety in target, sample matrix and assay.

## Variety worth having

Vary the target protein, the sample matrix (serum, plasma, saliva, urine,
culture supernatant, tissue homogenate), the assay, the skill level, the
containment and the durations. Keep every **field name** identical.

Include some hard rows: a negative `selectivity_margin`, a candidate flagged
`not_selective`, a BSL-2 sample. The model should write a sensible plan for a
candidate that probably will not work, not only for the easy ones.
