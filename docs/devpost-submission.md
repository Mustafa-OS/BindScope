# Devpost submission — copy and paste

---

## Elevator pitch (200 characters)

```
Take a binder from design to a lab plan, with the selectivity test in between. 17 of our 23 designs failed it.
```

*110 characters.* It names the selectivity test, which is the only part of this
nobody else does, and it ends on a number rather than on a feature.

Alternatives, if you would rather lead with the number or keep it shorter:

```
17 of 23 AI-designed binders passed the design tool's own filters and still bound the wrong thing. We catch them.
```
*113 characters.*

```
AI designs protein binders in an hour. Nothing checks they bind the right thing. We do. 17 of 23 failed.
```
*104 characters.*

---

## Project detail

A biosensor needs a recognition element: something that sticks to the thing you
want to detect. Tools like BoltzGen can design one from scratch in under an
hour, so that part is basically done.

What they don't do is check the binder is picky. A gluten sensor that also
sticks to every other wheat protein is not a gluten sensor. The design tool
never asks, because it was built to make a binder stick, not to make it
selective.

So we built the step that's missing.

### What it does

You type what you want to detect, in plain English: "I want to detect gluten in
bread for a customer with coeliac disease."

A chatbot narrows that to one molecule using five API tools against UniProt,
PubChem and RCSB. No web search, no model recall. Every identifier it reports
can be looked up by anyone. If the protein has no experimental structure it
stops and says so, because the design tool needs one to build against.

BoltzGen then designs binders against that structure, and Boltz-2 scores each
one twice: against the target, and against three interferents, meaning other
proteins realistically present in the same sample that a binder might confuse
for it. The gap between those two scores is the selectivity margin. AlphaFold
re-scores the top designs as an independent second opinion.

Our own fine-tuned model, running locally on the laptop, turns the design you
pick into a seven-stage lab protocol and a six-step bench session built to test
the margin it just predicted.

### What we found

Five protein targets, 23 designs. **All 23 passed BoltzGen's own quality
filters.** Six are selective. Seventeen bind an interferent at least as hard as
the target.

| Target | Designs | Selective | Best margin |
| --- | ---: | ---: | ---: |
| Bet v 1 (birch pollen) | 5 | 3 | +0.468 |
| Alpha/beta-gliadin (gluten) | 5 | 2 | +0.370 |
| Beta-lactoglobulin (milk) | 5 | 1 | +0.260 |
| Interleukin-6 | 5 | 0 | −0.037 |
| TNF-alpha | 3 | 0 | −0.074 |

For IL-6 and TNF-alpha there is no usable binder, and the app says that rather
than ranking five bad ones. On gliadin the two predictors agree about the
designs they both think are poor, then disagree by 0.51 on the one design worth
picking. A single confidence number hides that completely.

### How it is built

A FastAPI backend runs the stages and keeps every run on disk. The chatbot is
Claude Sonnet 5.5 with five database tools and no web access. Design and
scoring run on Tamarind. The lab planner is a LoRA fine-tune of Qwen3.5-4B,
trained through Adaption and run locally, about 100 seconds a plan. The
interface is React and TypeScript in an Electron app, with 3Dmol.js rendering
the real predicted binder-target complexes.

### What is real and what is not

The identifications and the Boltz scores are real, and anyone can re-query
them. 20 of the 23 designs render their own predicted complex rather than a
stock picture of the target. The lab plan's structure is learned from real
protocols, but its chemistry has not been checked by a wet-lab scientist. The
bench-results screen is simulated and labelled as such everywhere it appears.
Nothing here has been tested at a bench. The app says so rather than letting
you assume otherwise.

---

## Adaption — for the track

**Run / model ID:** `41c276d9-f68f-4e88-bf7d-21e6f2472f2e`
**Dataset ID:** `2417fbe9-64ab-4dd6-9b64-0f153da58115`

(Adaption returns a run ID, not a separate model ID — it streams you a LoRA
adapter rather than hosting the model.)

| | |
| --- | --- |
| Base model | Qwen/Qwen3.5-4B |
| Method | LoRA, instruction tuning, AutoScientist |
| Hyperparameters | 6 epochs, learning rate 1e-4 |
| Iterations | 3 of 3 completed |
| **Win rate** | **0.6957** vs the base model |
| Earlier run, for comparison | `820d0aa7-0c1e-4d71-8ff0-3a9dc56ca5f7` at 0.5733 |

**We used both halves of the platform** — Adaptive Data to generate the training
set, AutoScientist to fine-tune and evaluate.

We trained two adapters and ship one. The second was to convert the chat into a
job spec, but by the time a run starts the chat has already resolved the target
against UniProt and chosen a structure, so the pipeline builds that from the
chat's own output in a few lines of Python. Re-deriving it through a model
risked landing on a different accession. The adapter works; we found we did not
need it, and saying so is more useful than pretending both are in the path.

The interesting part is what happened in between. `datasets.invent` turned our
four hand-written protocols into 1,500 rows. We wrote a validator and ran it:
**zero of the 1,500 passed.** 1,291 had a field as prose where the interface
expects a list; 988 named binder formats the design tool cannot build; 328
weren't valid JSON; 202 had no real protein accession.

The lab content was mostly sound, so we repaired rather than regenerated — down
to 1,010 rows, proteins only, in the three formats BoltzGen actually builds.
Retraining on that took the win rate **0.5733 → 0.6957**. Same base model, same
method, same platform: the gain came from auditing the data, not changing the
model. `scripts/check_dataset.py` reproduces the 0-of-1,500 result in a minute.

We also turned augmentation off: it had produced ~94% unrelated rows, and
Adaption's own grader scored the enhancement at −2.2%.

**What 0.6957 means:** an LLM judge prefers our fine-tune to the base model that
often on held-out prompts. It is a preference score, not an accuracy figure.

---

## Figma — for the track

**File:** https://www.figma.com/design/t9yYnwxbQhuGRYeliG8C9s/AI-Hack-2026-%E2%80%94-Biosensor-Studio?node-id=0-1&t=rfTtAN9wA8nD2IJW-1

The interface was designed before it was built: three written design passes
produced a visual system, a component inventory and a frame list, all in
`docs/plan.md`, and the app implements them.

The design problem was specific. This product shows numbers that look like
measurements and are not — a predicted confidence score rendered like a lab
reading invites a scientist to trust it the same way. Three rules came out of
that and drive the whole interface: every number carries its method, units and
direction; missing evidence is a designed state, not an empty cell; simulated
data is labelled in the same visual weight as the data.

A full token set was specified first — colour, typography, spacing, radii,
elevation, focus. Two decisions worth pointing at: **focus is a different colour
from selection** (#2563EB against the #087F72 accent), so a keyboard user can
always tell which row is focused and which is chosen; and small text on the
selected-row tint uses a darker accent variant, because the base accent fails
contrast there. Colour is never the only signal — selection also carries an
outline and a label.

Twelve components were specified with full variant sets, and the variant lists
are long on purpose because the states that matter here are the unhappy ones:
the run strip has eight, the metric cell has four, the molecular stage has five
including "no pose" and "render failure".

The brief said: *"do not invent molecular structures or use decorative generated
art as scientific output."* We kept to it. The molecular stage shows real PDB
entries and real predicted complexes; the only generated artwork is a small
per-candidate sketch drawn from each design's own amino acid sequence, labelled
as a sketch.

---

## Built with

```
python, fastapi, uvicorn, pydantic, httpx
typescript, react, vite, electron, electron-builder
3dmol.js, motion, lucide-react
claude-api, anthropic-sdk
adaption, autoscientist, qwen, lora, peft, transformers, pytorch
tamarind-bio, boltzgen, boltz-2, alphafold
uniprot, pubchem, rcsb-pdb
supabase, postgresql
figma
```

### APIs, models and datasets used

| | |
| --- | --- |
| **APIs** | Anthropic Claude, Adaption, Tamarind Bio, UniProt REST, PubChem PUG REST, RCSB PDB, Supabase |
| **Models** | Claude Sonnet 5.5 (chat), Qwen3.5-4B + our LoRA (lab plan), BoltzGen, Boltz-2, AlphaFold2 |
| **Datasets** | Our own: 1,010-row lab-protocol set, generated with Adaptive Data from four hand-written seeds, audited and repaired. Reference data from UniProt and the RCSB PDB. |

---

## Before you submit — the repository

Submission requires a **public** repository. Two things must happen first:

1. **Rotate the Adaption and Tamarind keys.** They are readable in two commits
   on main — `c87046b`, which added them, and `aa27cec`, which removed them and
   so shows the old values in its diff. Blanking `.env.example` does not take
   them out of history: anyone can `git log -p` and read them.
2. Then flip the repository to public.

Do it in that order.
