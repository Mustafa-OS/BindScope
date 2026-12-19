# Interfaces between the three of us

Three people are building three parts. These are the contracts between them, so
nobody has to read anyone else's code.

```
  chatbot  ──►  MODEL 1  ──►  Tamarind  ──►  MODEL 2  ──►  front end
 (friend A)     (Mustafa, this repo)                      (friend B)
```

> **As built, Model 1 is not in this chain.** The contract below is still the
> one it was trained against and still describes `job_spec.json` exactly. What
> changed is upstream: the chatbot moved to Claude with UniProt, PubChem and
> RCSB tools, so by the time it hands over, the target is already resolved and
> a structure already chosen. `backend/app.py` therefore builds the job spec
> from the chatbot's own output in Python, and only takes the Model 1 branch
> for a run that arrives without an identified target. Contract 1 and Contract
> 2 below still hold — read them as the shape of the data, not as proof that a
> model produces it.

---

## Contract 1. Chatbot → Model 1

**Friend A owns everything left of this line. Mustafa owns everything right of it.**

Model 1's input is a **markdown research brief**, not JSON and not a chat
transcript. The chatbot's job is to end up with a brief in this exact shape:

```markdown
## Target
Name, UniProt accession if it is a protein, a PDB id if one exists, approximate
mass. For a small molecule, the PubChem CID and SMILES instead.

## Why it is measured
Clinical reason, in prose.

## Candidate recognition elements
Two to four options, each naming its modality: nanobody, mini-protein, peptide
or small-molecule binder. Say which you would choose and why.

## Known interferents
Exactly three molecules that would realistically be mistaken for the target in
this sample. Why each one interferes. A UniProt accession or PubChem CID each.

## Suggested validation assay
One of: sandwich ELISA, competitive ELISA, bio-layer interferometry,
surface plasmon resonance.

## Sources
A URL for every factual claim.
```

Six headings, that order, every time. The prose under them can be any length or
reading level. The headings are the contract.

**Why prose and not JSON.** If the chatbot returned a clean job spec, Model 1
would have nothing to do and a judge would ask why we fine-tuned anything.
Claude does open-ended research; the fine-tune does strict conversion. Keep the
split.

**Reference implementation:** `scripts/claude_research.py`. It already does this
with Claude Opus 5.5 and server-side web search, and caches every brief to
`data/briefs/`. Friend A can replace it, extend it with a conversation that asks
clarifying questions first, or keep it and build the chat layer on top. If you
replace it, keep `research(request) -> str` as the function signature and the
pipeline will not notice.

**Phrasing matters.** Some requests get declined by Claude's safety classifier.
"I want to sense interleukin-6" was declined under the `bio` category; "Design an
antibody-style capture reagent for an interleukin-6 immunoassay used in hospital
diagnostics" passes. Name the assay and the clinical setting.

---

## Contract 2. Model 1 → Tamarind

Mustafa owns both sides. Documented here so it is not a black box.

Model 1 emits `job_spec.json`. Before anything else happens to it:

1. `pipeline.normalise_job_spec` closes every enum and repairs what the model got
   wrong, recording each repair.
2. `verify.verify_spec` checks every UniProt accession and PDB id against the
   real databases and overwrites the model's values with authoritative ones.
3. `tamarind_runner.build_design_settings` maps the spec onto BoltzGen settings.

Modality mapping, verified against Tamarind's own tool schema:

| Model 1 says | BoltzGen gets |
| --- | --- |
| `nanobody` | `de-novo-nanobody` |
| `mini_protein` | `protein` + `lengthRange` |
| `peptide` | `peptide` + `lengthRange` |
| `small_molecule_binder` | `small-molecule-binder` + `targetSmiles` |

`scripts/test_contract.py` validates all of these against Tamarind's
`/validate-job` endpoint, which costs no compute. Run it after any change to
either side.

---

## Contract 3. Backend → front end

**Friend B owns everything right of this line.**

The API is at `http://127.0.0.1:8000`. Fire and poll, because a design run takes
minutes and no HTTP request should wait on one.

| Call | Does |
| --- | --- |
| `GET /health` | Which model backends are live, which fixtures exist |
| `GET /demo-targets` | The demo requests, and resolved target metadata |
| `POST /analyse` `{request, use_fixtures}` | Starts a run, returns `{run_id, stages}` |
| `GET /status/{run_id}` | Poll this. `{state, stage, stages, error}` |
| `GET /result/{run_id}` | The whole run once state is `done` |
| `GET /runs` | Recent runs |
| `GET /structure/{pdb_id}` | A PDB file, for the 3D viewer |

`state` is one of `queued`, `running`, `done`, `failed`, `refused`.
`stages` has one entry per stage, each `{status, detail, at}`, where status is
`pending`, `running`, `done`, `done_with_warnings`, `skipped` or `failed`.

The six stages in order: `research`, `spec`, `design`, `score`, `rank`, `plan`.

A `done` result contains:

```jsonc
{
  "request": "...",
  "state": "done",
  "brief": "the markdown research brief",
  "job_spec": { /* target, interferents, modality, assay, ... */ },
  "repairs": ["every field the pipeline had to correct"],
  "identity_checks": [ /* per entity, what was verified or corrected */ ],
  "identity_summary": {"checked": 4, "verified": 4, "corrected": 4,
                       "mismatched": 0, "cleavage_products": 0},
  "candidates": [{
    "design_id": "D02", "sequence": "...", "length": 124,
    "target_iptm": 0.854,
    "interferents": [{"name": "calcitonin", "iptm": 0.330}, ...],
    "selectivity_margin": 0.524,
    "worst_interferent": "calcitonin",
    "flags": ["binds_target", "selective"]
  }],
  "selectivity": {"interferents": ["..."], "rows": [ /* table-ready */ ]},
  "protocol": { /* seven stages, equipment, consumables, controls, safety */ },
  "protocol_problems": ["anything inconsistent with the selectivity table"]
}
```

### Four rules for the interface

1. **Never call `.map` on anything from a model without guarding it.** A fallback
   model returned `safety_notes` as a paragraph instead of a list and blanked the
   entire page. The backend normalises it now, but guard anyway.
2. **The selectivity table is the product.** Rank by `selectivity_margin`, not by
   `target_iptm`. A binder that grips the target and everything else is useless.
3. **Show the simulated label.** Lab actions and example readings are simulated.
   It must be visible on screen, not buried in a README.
4. **Design the waiting.** A design run takes minutes. Name the stage and who is
   doing the work rather than showing a spinner.

A working placeholder lives in `frontend/`. Take it, replace it, or read it for
the shapes. `npm run dev` on 5173, backend on 8000.
