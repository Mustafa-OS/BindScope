# What to do in the app

Written against the interface as it stands at 05:20 on 15 November 2026. Every
number below is on screen — nothing here is aspirational.

**Before you start:** the backend must be up (`:8000`) and the dev server on
`:5173`. Electron loads from the dev server, so both are needed.

```bash
curl -s http://127.0.0.1:8000/health | python3 -m json.tool
```

Wanted: `"ok": true` and `"local": {"protocol": true}` — that second one means
the lab plan is running on your fine-tune, not a hosted stand-in.

---

## The 90-second version

Open **Bet v 1** → look at D001 → open **TNF-alpha** → look at any design.

That contrast is the whole project. One target where the tool found a selective
binder, one where it found none — and it tells you which is which before anyone
spends money.

---

## The full walk

### 1. Projects

Five targets, all measured on Tamarind. Read the second line of each row aloud:

| Project | |
| --- | --- |
| Alpha/beta-gliadin MM1 | 5 designs. **2 selective**, 3 not |
| Bet v 1 | 5 designs. **3 selective**, 2 not |
| Beta-lactoglobulin | 5 designs. **1 selective**; 4 bind an interferent harder |
| Interleukin-6 | All 5 passed BoltzGen. **None is selective** |
| TNF-alpha | All 3 passed BoltzGen. **None is selective** |

**6 of 23 designs are selective.** Every one of the 23 passed BoltzGen's own
filters first — the point of this pipeline is catching the other 17.

### 2. Open Bet v 1 — the one that works

The candidate list is ranked best first, so **D001** opens selected.

- The 3D view is the **real structure, PDB 4A80**. Drag to rotate.
- The sequence strip is the design's own 133 residues, coloured by hydropathy.

Scroll to **Evidence**:

- Structure confidence **73 / 100 iPTM**, ranked **#1 of 5**
- **Interferent predictions** — Conglutin-7 14, ovalbumin 15, albumin 26
- **Selectivity margin 0.468 — predicted, not measured**
- Target binding and physical validation both read **not tested**

Say the margin out loud: the binder scores 73 against birch pollen and 26
against the nearest thing it might confuse it with. That gap is the result.

### 3. Open Interleukin-6 — the one that does not

Same screens, opposite answer. D010 is **ranked #5 of 5**, confidence 21, and
the margin is **−0.037**: it binds interleukin-8 *more* strongly than IL-6.

Every IL-6 design fails this way. BoltzGen produced ten designs and **none of
them passed its own filters** — so the honest answer for this target is "no
usable binder", and the app says so rather than ranking five bad ones as if one
were a winner.

### 4. Prepare — what the fine-tune wrote

From any project, **Prepare**. "From DNA to tested protein": a seven-stage
timeline, **17d 6h planned**, work and wait shown separately — order the gene,
transform, express, purify, assay the target, assay each interferent, analyse.

That plan is written by **your fine-tuned Qwen3.5-4B, on this laptop's GPU**,
about 70 seconds per plan. Win rate **0.6957** against the base model.

### 5. Experiment — the bench session

**Start test demo.** Six steps, and the molecules are real:

| Step | Channel | |
| --- | --- | --- |
| 1 Confirm setup | — | candidate, sample ID, readout, equipment |
| 2 Assay buffer | A | the blank |
| 3 **Bet v 1 sample** | B | the target |
| 4 **Conglutin-7 sample** | C | the interferent it came closest to confusing |
| 5 Control sample | D | non-specific binding |
| 6 Review data | — | measured margin vs predicted |

Channel C is the one to point at: it carries **the interferent the design scored
closest to**, not whichever was listed first. That is the comparison the margin
is about.

### 6. Results

"Target response is 4.2× the interferent response", with signal-to-blank,
selectivity and non-specific signal, five samples per channel with error bars.

**This screen is simulated** and labelled *Illustrative demo data*. No
experiment has been performed. Leave that label on screen.

---

## What to say about the model

> The lab plan is written by our own fine-tuned Qwen3.5-4B running on this
> laptop. It beats the base model 0.6957 on held-out prompts.

Both true. What **not** to say: that 0.6957 is an accuracy figure. It is a
preference score from an LLM judge against the base model on prompts drawn from
the same synthetic data we generated. It does not measure whether the chemistry
is right, and no wet-lab scientist has reviewed those protocols.

If someone asks where the training data came from, the honest answer is: four
protocols we wrote by hand, expanded to 1,500 rows by Adaption, then audited —
**zero of those 1,500 passed our own validator** — and repaired down to 1,010
clean rows, proteins only, in the three binder formats BoltzGen can build.
Retraining on that took the win rate from 0.5733 to 0.6957. The improvement came
from fixing the data, not the model.

## What is real and what is not

| | |
| --- | --- |
| Target identity, structure, resolution | **real** — UniProt and the RCSB, re-queryable |
| iPTM scores and selectivity margins | **real** — BoltzGen and Boltz-2 on Tamarind |
| Boltz-2 vs AlphaFold agreement (gliadin) | **real** — and they disagree on the best design |
| The seven-stage plan | written by your fine-tune, **not reviewed by a scientist** |
| The bench session's six steps | built from the run, deterministic |
| The Results screen | **simulated**, and labelled |

## If something breaks

- Candidates show demo numbers → that project has no run linked. Open another.
- Electron shows nothing → check `:5173` is up; Electron loads from it.
- A plan takes ~70s the first time → the 9GB model is loading onto the GPU.
