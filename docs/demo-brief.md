# Demo brief

State at 05:30, 15 November 2026. Every figure here is from the running system.

---

## 1. What exists

### Five measured targets

Each one designed by BoltzGen and scored by Boltz-2 on Tamarind. No placeholders.

| Target | UniProt | Structure | Designs | Selective | Best margin |
| --- | --- | --- | ---: | ---: | ---: |
| Bet v 1 (birch) | P15494 | 4A80 | 5 | 3 | **+0.468** |
| Alpha/beta-gliadin MM1 | P18573 | 2NNA | 5 | 2 | +0.370 |
| Beta-lactoglobulin (milk) | P02754 | 1BEB | 5 | 1 | +0.260 |
| Interleukin-6 | P05231 | 1ALU | 5 | **0** | −0.037 |
| TNF-alpha | P01375 | 2E7A | 3 | **0** | −0.074 |

**6 of 23 designs are selective.** All 23 passed BoltzGen's own filters first.

### The pipeline

```
chat (claude-sonnet-5-5, database tools only)
  → BoltzGen on Tamarind
  → Boltz-2 selectivity panel (+ AlphaFold second opinion on gliadin)
  → lab plan (our fine-tune, on this laptop)
  → bench session
```

### What is real and what is not

| | |
| --- | --- |
| Accessions, structures, resolutions | **real** — UniProt and RCSB, re-queryable live |
| iPTM scores, selectivity margins | **real** — BoltzGen and Boltz-2 on Tamarind |
| Boltz-2 vs AlphaFold on gliadin | **real** — and they disagree on the best design |
| The seven-stage lab plan | written by our fine-tune, **not reviewed by a scientist** |
| The six bench steps | derived from the run, deterministic |
| The Results screen | **simulated**, and labelled on screen |

---

## 2. The demo, in order

### Open with the chat — this is the differentiator

New project → type:

> I want to detect gluten in bread for a customer with coeliac disease

**24 seconds, 16 database lookups.** It confirms Alpha/beta-gliadin MM1,
P18573, structure 2NNA at 2.1 Å.

Point out three things while it runs:

1. **No web search.** UniProt, PubChem and the RCSB only. Every identifier on
   screen can be re-queried by anyone in the room.
2. **It rejected nine alternatives.** Of ten reviewed alpha/beta-gliadins, only
   P18573 has an experimental structure. The *tool* refused the others —
   `confirm_target` rejects an accession with no structure, because BoltzGen
   builds against one. The model does not get to overrule that.
3. **It volunteers caveats.** That 2NNA is an HLA-DQ8 complex holding a gluten
   peptide, not the free protein. That baking changes which epitopes are
   exposed. Nobody asked it for those.

### Design → the result that matters

Real Tamarind output, five candidates, ranked by selectivity margin:
**D001 +0.370, D004 +0.01, D002 −0.04**.

Then open **Bet v 1** and **Interleukin-6** side by side. One target where the
tool found a selective binder at +0.468, one where it found none and says so.
**That contrast is the project.**

For IL-6, BoltzGen produced ten designs and none passed its own filters. The
app reports "no usable binder" rather than ranking five bad ones.

### Prepare → where the fine-tune appears

Seven stages, work and wait split, ~10 days planned. Footer names the model.

### Experiment → the bench session

Six steps. Channel B is the target by name, **channel C is the interferent the
design scored closest to** — the comparison the margin is about. The last step
states the predicted margin and what measurement would contradict it.

### Results

4.2× selectivity. **Simulated, and labelled.** Leave the label on.

---

## 3. The fine-tuned model — answering questions

### What it does

In: a job spec plus the chosen candidate. Out: the seven-stage lab plan.

It does **no biology**. Every fact in the product — accessions, structures,
iPTM, margins — comes from the databases and Boltz at runtime. The model does
one job: convert a spec into a correctly-shaped plan.

### The numbers

| | |
| --- | --- |
| Base | Qwen3.5-4B |
| Method | LoRA, instruction tuning, via Adaption AutoScientist |
| Training data | 1,010 rows, proteins only, three binder formats |
| Training | 126 steps, 6 epochs, batch size 1 |
| Final eval loss | 0.079 |
| **Win rate** | **0.6957** |
| Runs on | this laptop's GPU, ~70 s per plan |

### What 0.6957 actually measures — say this carefully

An LLM judge compares the fine-tune's output against **the base model's**, on
held-out prompts, and 0.6957 is how often it prefers the fine-tune.

**It is a preference score, not an accuracy figure.** The held-out prompts come
from the same synthetic distribution the model trained on, so it measures
consistency with that data. Both models could be confidently wrong about the
same chemistry and this number would not move.

If asked directly: *"It means our model beats the base model 70% of the time on
held-out prompts, judged by an LLM. It does not mean the protocols are 70%
correct — nothing here measures that."*

### What was tested, and what was not

**Tested, programmatically, on every run:**
- nine top-level fields present, in order
- exactly seven stages, with the required names
- equipment drawn from a closed fourteen-item list, never invented
- `controls` and `safety_notes` are lists, not prose
- the interferent stage names every interferent in the job spec
- 1,010 / 1,010 training rows pass that same validator

**Not tested:**
- whether the durations, reagents or volumes are scientifically right
- whether any protocol would work at a bench
- **no wet-lab scientist has reviewed any of it**

### Where the training data came from

Four lab protocols we wrote by hand → Adaption's `datasets.invent` expanded
them to 1,500 rows → we audited those, and **zero of 1,500 passed our
validator**:

```
1291  safety_notes a string, not a list
 988  binder formats BoltzGen cannot build (scFv 382, affibody 285…)
 328  prompt not valid JSON
 202  no real UniProt accession
 186  distinct modality strings, some not biology at all
```

Repaired rather than regenerated — the lab content was fine, the labels were
wrong — down to **1,010 clean rows**, proteins only, in the three formats
BoltzGen can actually build.

**Win rate went 0.5733 → 0.6957.** The gain came from fixing the data, not from
changing the model. That is the most defensible claim in the whole project.

### Awkward questions, and honest answers

**"Why fine-tune at all — couldn't a big model do this?"**
Yes, and better prose. The fine-tune buys format discipline and runs locally, so
no lab data leaves the machine and there is no per-call cost. Honestly: at 126
steps it has not fully learned the task, which is why the local path still
supplies the instruction in the prompt.

**"126 steps sounds tiny."**
It is. AutoScientist samples a subset regardless of how much data you give it —
1,010 rows produced 126 steps at batch size 1. That is a platform behaviour we
did not control and would investigate with more time.

**"Is the lab plan trustworthy?"**
The shape is. The chemistry has not been reviewed by anyone qualified. We would
not run it without a supervisor reading it first.

**"What would you do with another week?"**
Have a wet-lab scientist rewrite the four seed protocols, regenerate from those,
and evaluate against published methods rather than against the base model.
