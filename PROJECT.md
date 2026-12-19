# Recognition — project handover

A biosensor recognition-element designer, built at the Imperial AI Hackathon,
14–15 November 2026. This file is everything a new person needs to pick up work.

**Deadline: submissions close Sunday 12:00 on Devpost.**
Main track: AI for Science. Also entered for Best-Designed AI Product (Figma)
and Best Use of Adaption.

---

## 1. What it does, in one paragraph

A biosensor has three parts: a **recognition element** that binds what you are
looking for, a transducer that turns binding into a signal, and the electronics.
We build the recognition element and prove it is selective. You say what you want
to detect; the system researches the target, writes a design specification,
generates nanobody candidates, scores every one against the target **and against
three interferents from the same sample**, ranks them, and writes a lab plan for
the winner. The transducer and the electronics are out of scope and we say so.

**Selectivity is the whole claim.** A binder that grips C-reactive protein and
also grips serum albumin is useless in serum, where albumin is a thousand times
more abundant. Nobody checks this automatically. We do.

---

## 2. The pipeline

```
 "I need a sensor for CRP in serum"
        │
   CHATBOT            conversational intake, builds a Brief
        │             three-layer injection defence
        ▼
   CLAUDE OPUS 5.5    literature research with web search
        │             returns prose, deliberately not JSON
        ▼
   JOB SPEC           built in Python from the chat's identified target
        │             (MODEL 1, a fine-tuned Qwen3.5 4B, was trained for
        │              this and is not in the path - see §3)
   VERIFY             every accession and PDB id checked against
        │             UniProt and the RCSB; model values overwritten
        ▼
   TAMARIND
        ├─ structure       fetched from the RCSB
        ├─ BoltzGen        design 100 nanobodies
        ├─ Boltz-2         score each against the target
        └─ Boltz-2         score each against 3 interferents
        │
   RANK               plain Python, on selectivity margin, no model
        │
   MODEL 2            fine-tuned Qwen3.5 4B: → seven-stage lab plan
        │
   UI                 3D structure, selectivity table, lab bench
```

Three JSON shapes carry everything: `job_spec.json`, `candidate.json` and
`protocol.json` (Model 2). They are documented in `docs/interfaces.md`.
`docs/interfaces.md` describes `job_spec.json` as Model 1's output, which is the
contract Model 1 was trained against; in the shipped path Python produces it.

---

## 3. Current state

| Piece | State |
| --- | --- |
| Intake chatbot | **Working.** Merged from the team's `chatbot` branch, moved to Claude. |
| Claude research | **Working.** Web search on, briefs cached, refusal ladder. |
| Model 2 (lab plan) | **Working.** Fine-tuned through Adaption, 0.6957 win rate, runs locally, ~100 s a plan. |
| Model 1 (job spec) | **Trained, not shipped.** The chat resolves the target, so Python builds the spec. The adapter still loads and runs. |
| Identifier verification | **Working.** 15-case regression suite. |
| Tamarind integration | **Working.** Contract-tested for every modality. |
| Ranking and selectivity | **Working.** Self-tested. |
| Backend API | **Working.** 15 routes, fire-and-poll. |
| Placeholder UI | **Working.** Being replaced by a teammate's design. |
| Supabase | **Working.** Project live, runs mirrored, email sign-in. |
| Real design data | **One target.** TNF-α measured end to end; CRP still running. |

Check it yourself:

```bash
python scripts/demo_check.py --live
```

It verifies every link and prints a readiness report. It currently says
**READY TO DEMO**, with one expected warning that the trained adapters are not
downloaded yet.

---

## 4. Running it

```bash
pip install -r requirements.txt
cp .env.example .env        # fill in the keys
python -m uvicorn backend.app:app --port 8000
cd frontend && npm install && npm run dev -- --port 5173
```

Keys needed in `.env`: `ADAPTION_API_KEY`, `ANTHROPIC_API_KEY`,
`TAMARIND_API_KEY`, and optionally `SUPABASE_URL` / `SUPABASE_ANON_KEY`.
Without Supabase everything still works, locally.

**The demo runs offline from saved fixtures.** That is deliberate: a live demo
must not depend on a queue or a network.

---

## 5. The scientific result

This is what the main track is won on, and it is measured, in
`docs/finding-selectivity.md`.

**Finding 1: pool size.** Zero designs passed BoltzGen's filters at
`numDesigns: 15`; fourteen passed at 100, same target and settings. BoltzGen's
published "testing ≤15 designs" means 15 **laboratory-tested survivors** selected
from a much larger generated pool, not 15 generated. Anyone reading the headline
literally gets nothing, as we did for two hours.

**Finding 2: filters do not mean selective.** The top three TNF-α designs, all of
which passed BoltzGen's own filters, re-scored with Boltz-2:

| Design | BoltzGen | vs target | Worst interferent | Margin |
| --- | --- | --- | --- | --- |
| D002 | 0.617 | 0.145 | 0.219 (IL-1β) | **−0.074** |
| D003 | 0.489 | 0.199 | 0.292 (IL-6) | **−0.093** |
| D001 | 0.520 | 0.300 | 0.449 (IL-6) | **−0.149** |

Every margin negative: all three bind a serum interferent more strongly than
their own target. TNF-α is in BoltzGen's own benchmark set at 80% success, so
this is not a hard target chosen to fail. The screen costs ~70 seconds per
design.

We do **not** claim design-time and complex-prediction confidence are the same
quantity, or that these designs would fail at a bench. The margins are the
finding.

---

## 6. The open problem: win rates below 0.5

Both fine-tunes are currently **losing** to their base model on Adaption's judge.

| Run | Data | Epochs | Win rate |
| --- | --- | --- | --- |
| intake | 100 audited + 1,200 augmented | 1 | 0.315 |
| labplan | 100 audited + 1,200 augmented | 1 | 0.409 (up from 0.265) |
| intake, epoch test | 50 + 1,250 augmented | **4** | running |
| intake, full data | **1,500 real rows** | **3** | running |

**Diagnosis.** Adaption derives `n_epochs: 1` whatever the dataset size —
confirmed by calling their own `recommend_hyperparams`. One pass cannot teach an
exact output schema; three to five is normal at this scale. Two runs with more
epochs and more real data are in flight.

**If it does not clear 0.5**, report it honestly and lead with our own
evaluation, which measures what the pipeline needs: parse rate, schema
completeness, enum validity, and invention. The baseline there is stark — the
bare base model produces no JSON at all, emitting repeating digits.

```bash
python scripts/compare_runs.py      # every run and its win rate
```

---

## 7. Where things live

```
backend/app.py        FastAPI. Fire-and-poll, 15 routes.
chat/                 the intake chatbot, merged from the team branch
  guards.py           pattern checks for override and off-topic
  providers.py        scope classify → propose → review, on Claude
  bridge.py           Brief → research request, with a refusal ladder
scripts/
  claude_research.py  step 1, literature research
  models.py           both fine-tunes behind one interface
  pipeline.py         ranking, selectivity, schema repair
  verify.py           identifiers against UniProt and the RCSB
  targets.py          UniProt and PDB lookup
  tamarind_runner.py  BoltzGen and Boltz-2
  prompts.py          dataset prompts, built from the seeds
  gen_dataset.py      dataset generation on Adaption
  launch_training.py  AutoScientist runs
  compare_runs.py     all runs and win rates
  evaluate.py         held-out evaluation
  demo_check.py       one-command readiness report
  store.py            optional Supabase mirror
data/
  seeds_model1.json   12 hand-written worked examples
  seeds_model2.json
  fixtures/           design results; "source" says real or placeholder
  targets/            cached sequences and structures
  briefs/             cached research briefs
docs/
  interfaces.md             contracts between the three workstreams
  how-the-models-were-made.md   dataset and training, for the demo
  finding-selectivity.md    the scientific result
  design-results.md         the full BoltzGen investigation
  tamarind-notes.md         API gotchas learned the hard way
  intake-model-choice.md    why the chatbot runs on Sonnet, measured
  demo-script.md            the scenario to run, with real timings
frontend/             the real UI, React + Vite + TypeScript
supabase/             schema.sql and SETUP.md
```

---

## 8. Things that will bite you

- **`useMSA: False` on every Boltz job.** With MSA on they queue ~28 minutes.
- **BoltzGen needs ~100 designs**, not 15. See §5.
- **Claude's safety classifier declines some phrasings** of legitimate
  diagnostics requests under the `bio` category. "I want to sense interleukin-6"
  was refused; naming the assay and clinical setting passes. The bridge offers
  four phrasings and works down the list.
- **Adaption's generation queue is congested.** 1,500-row jobs took 4+ hours
  tonight while 100-row jobs took 3 minutes.
- **A failed Tamarind job still bills compute.** Validate first — it is free.
- **Never call `.map` on model output without a guard.** A fallback model
  returned `safety_notes` as a paragraph and blanked the whole UI.
- **Keys never go in `.env`-shaped files that git tracks.** `.env` and
  `frontend/.env.local` are gitignored; `.env.example` is the template that
  ships. The repository is private, so it carries the hackathon-issued Adaption
  and Tamarind keys for the team - rotate both before making it public. The
  Anthropic key is personal and is never committed.

---

## 9. What is left

1. **Training must clear 0.5.** Two runs in flight; see §6.
2. **Download the adapters** when training finishes:
   `python scripts/download_model.py --all`, then set
   `BIOSENSOR_MODEL_BACKEND=local`.
3. **Run the real evaluation**: `python scripts/evaluate.py --model 1 --backend local --limit 100`
4. **Replace the CRP placeholder fixture** with real output when `crp-n100` lands.
5. ~~The teammate's UI replaces `frontend/`.~~ Done - `frontend/` is now the
   real app. Shapes are in `docs/interfaces.md`.
6. **README and Devpost** by 11:45 Sunday.
