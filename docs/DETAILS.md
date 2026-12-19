# Biosensor Studio: full details

Imperial AI Hackathon, 14–15 November 2026.
Main track: **AI for Science**. Also entered for **Best use of Boltz**, **Best Use of Adaption** and **Best-Designed AI Product**.

## The problem

A biosensor has three parts: a **recognition element** that binds what you are looking for, a transducer that turns binding into a signal, and the electronics that read it out.

The recognition element decides whether the whole device works. Designing one is slow, and the hard part is not binding the target. It is *not* binding everything else in the sample. A nanobody that grips C-reactive protein and also grips serum albumin is useless in serum, where albumin is a thousand times more abundant.

**We build the recognition element and we prove it is selective before anyone touches a bench.** The transducer and the electronics are out of scope, and we say so.

## What it does

You type what you want to detect. The system:

1. **Researches the target**: Claude reads the literature with web search and writes a brief: what the target is, why it is measured, which recognition modalities suit it, and which three molecules in that sample would realistically be confused for it.
2. **Writes a design job spec**: our first fine-tuned model converts that prose into strict JSON: target, modality, interferents, the exact jobs to run, and the success criteria.
3. **Designs binders**: BoltzGen, on Tamarind Bio, generates nanobody candidates against the target structure.
4. **Scores selectivity**: Boltz-2 scores every candidate against the target *and against each interferent*. This panel is the point of the project.
5. **Ranks them**: deterministic Python, on the selectivity margin.
6. **Writes a lab plan**: our second fine-tuned model turns the chosen candidate into a seven-stage protocol: order the gene, transform, express, purify, assay against target, assay against each interferent, analyse. With equipment, consumables, timings, controls and containment level.

## How the models divide the work

| Model | Job | Why this model |
| --- | --- | --- |
| Claude Opus 5.5 | Open-ended literature research | Frontier reasoning and web search. Output is prose, deliberately not JSON. |
| ~~**Fine-tune 1**~~ (Qwen3.5 4B + LoRA) | Brief → job spec JSON. **Trained, not in the shipped path** (see below). | Strict structured conversion on hardware we own. A base 4B cannot do this. |
| Plain Python | Chat → job spec JSON, as actually shipped | The chat has already resolved the target against UniProt and picked a structure, so there is nothing left to infer. |
| BoltzGen | Generate binder candidates | Published 66–80% success on protein targets with ≤15 designs. |
| Boltz-2 | Score each complex | Structure and interface confidence for binder × target and binder × each interferent. |
| Plain Python | Rank and build the selectivity table | Deterministic, inspectable, no model in the loop. |
| **Fine-tune 2** (Qwen3.5 4B + LoRA) | Spec + candidate → lab plan | Fixed schema, fixed equipment vocabulary, consistent timings. |

Claude does what frontier models are good at. The fine-tune does the strict conversion reliably and cheaply. That gap is exactly what the Adaption win rate measures.

**Why fine-tune 1 is not in the path.** We trained it to turn a research brief
into a job spec, and it works. Then the intake chatbot moved to Claude with
database tools, and by the time a run starts it has already resolved the target
against UniProt and chosen a structure. Asking a model to restate that is worse
than copying it: `backend/app.py` takes the deterministic branch when the run
carries an identified target, which is every run the app starts. Re-deriving the
spec through a model had previously landed on a different accession. One local
model call happens per run, and it is the lab plan.

## Honesty about what the numbers mean

- **In-silico scores filter candidates. They do not prove binding.** Re-scoring a designed binder with a structure predictor is a weak proxy. We rank on the **selectivity margin** (the same binder against target versus interferents) because that is a relative comparison where predictor miscalibration largely cancels. Absolute thresholds are advisory labels only and play no part in the ordering.
- **Lab actions and example readings are simulated.** No experiment has been performed.
- **Small-molecule targets are supported but weak.** Published de novo protein binders reach only 30–250 µM against small molecules. Our demo uses protein biomarkers, where the tools actually work. The tool says so when you ask for a small molecule.
- **Any fixture file marked `"source": "placeholder"` contains simulated numbers**, not Boltz output.

## Running it on your own laptop

The demo video shows the whole thing end to end. To run it yourself:

**1. Get the code.**

```bash
git clone https://github.com/Mustafa-OS/BindScope.git
cd BindScope
```

**2. Add your API keys.** Copy the template and fill in the four that matter.

```bash
cp .env.example .env
```

| Key | Where to get it | Needed for |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | console.anthropic.com | The chat that identifies the target |
| `TAMARIND_API_KEY` | app.tamarind.bio | BoltzGen, Boltz-2 and AlphaFold |
| `ADAPTION_API_KEY` | your Adaption dashboard | Downloading the fine-tuned adapter |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | your Supabase project | Optional. Syncing runs between machines |

The five measured runs are committed, so the app opens on real data without
any key at all. Keys are only needed to design a *new* target.

**3. Install and fetch the model.**

```bash
pip install -r requirements.txt
python scripts/download_model.py --all
```

That pulls the LoRA adapter from Adaption into `checkpoints/`. It is 181 MB and
is not in this repository. Without it the lab plan falls back to hosted
inference.

**4. Start the backend.** Leave this running.

```bash
uvicorn backend.app:app --port 8000
```

It loads the fine-tune onto the GPU at start-up and prints `local model warm in
Ns` when it is ready. On an Apple Silicon Mac that is 11 to 33 seconds.

**5. Start the interface**, in a second terminal.

```bash
cd frontend && npm install && npm run dev
```

Open the desktop app instead with `npm start`, or just visit the address Vite
prints. Both talk to the backend on `127.0.0.1:8000`; nothing leaves the
machine.

### If something is not working

```bash
python scripts/demo_check.py
```

Checks every link in the chain and prints a readiness report. Exit code 0 means
ready.

| Script | What it does |
| --- | --- |
| `scripts/targets.py --demo` | Fetch target sequences from UniProt and structures from the RCSB PDB |
| `scripts/claude_research.py --demo` | Cache research briefs for the demo targets |
| `scripts/gen_dataset.py --model 1` | Estimate, then generate a training set on Adaption |
| `scripts/launch_training.py --model 1 --go` | Launch an AutoScientist fine-tuning run |
| `scripts/auto_launch.py` | Watch the datasets and launch training when they are ready |
| `scripts/evaluate.py --model 1` | Score a model on held-out rows |
| `scripts/pipeline.py` | Self-test of the ranking and selectivity logic |

## Evaluation

Adaption reports a win rate against the base model from its own judge. We also run four deterministic checks on 100 held-out rows that anyone can re-run:

| Check | What it measures |
| --- | --- |
| `parses` | The reply is valid JSON at all |
| `schema` | Every required field is present |
| `enum_valid` | Closed-vocabulary fields hold allowed values |
| `no_invention` | Every interferent or piece of equipment named in the output appeared in the input |

The last one matters most: it measures whether the model makes things up.

## APIs, models and datasets

**APIs**
- Adaption Labs: Adaptive Data (`datasets.invent`), AutoScientist fine-tuning, Responses API for hosted stand-in models
- Anthropic: Messages API, `claude-opus-5-5`, with the server-side web search tool
- Tamarind Bio: job submission for BoltzGen and Boltz-2
- UniProt REST: target sequences and annotations
- RCSB PDB: target structures

**Models**
- `claude-opus-5-5`: research
- `Qwen/Qwen3.5-4B`: base model for both fine-tunes, LoRA
- `deepseek-v4-flash` on Adaption: hosted stand-in during development
- BoltzGen: binder design
- Boltz-2: complex structure and interface scoring

**Datasets**
- Both training sets were generated with Adaption's Adaptive Data from hand-written seed examples in `data/seeds_model1.json` and `data/seeds_model2.json`. No human subject data, no proprietary data.
- Target and interferent sequences from UniProt; structures from the RCSB PDB.

## Repository layout

```
backend/app.py        FastAPI, fire-and-poll
scripts/
  claude_research.py  step 1 - research brief
  models.py           both fine-tunes behind one interface
  pipeline.py         ranking, selectivity, schema repair
  targets.py          UniProt and PDB lookup
  prompts.py          dataset prompts built from the seeds
  gen_dataset.py      dataset generation on Adaption
  launch_training.py  AutoScientist runs
  evaluate.py         held-out evaluation
data/
  seeds_model1.json   hand-written worked examples
  seeds_model2.json
  targets/            cached sequences and structures
  briefs/             cached research briefs
  fixtures/           design results for offline demo
```
