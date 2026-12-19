# How the two models were made

Written to be read out. Every number here was measured on our own account on
14 November 2026, and every claim can be re-run from this repository.

## What the two models are

Neither model does biology. Both do strict conversion, and that is the point.

**One of them ships.** Model 2 writes the lab plan and runs on every job. Model
1 was trained to turn a research brief into a job spec, and it does, but the
intake chatbot moved to Claude with database tools partway through: it now
resolves the target against UniProt and picks a structure before a run starts,
so the pipeline copies that into the job spec in Python rather than asking a
model to restate it. Everything below about how Model 1 was built and measured
is accurate. It is simply not in the path a run takes.

| | Model 1, "intake" | Model 2, "labplan" |
| --- | --- | --- |
| In | A markdown research brief | A job spec plus the chosen candidate |
| Out | `job_spec.json` | A seven-stage lab plan |
| Base | Qwen3.5 4B | Qwen3.5 4B |

The facts in the pipeline never come from these models. They come from Claude's
literature research, and from UniProt and the RCSB PDB, which we check every
identifier against at runtime.

---

## Part 1. How the dataset was made

### Step 1: twelve worked examples, written by hand

Eight for Model 1, four for Model 2, in `data/seeds_model1.json` and
`data/seeds_model2.json`. Each one pairs a realistic input with the exact output
we want.

They are grounded in real public data. Every UniProt accession and PDB id in
them is real and was verified: P02741/1B09 for CRP, P19429 for troponin I,
P05231/1ALU for IL-6, and so on. All twelve resolved correctly when we fetched
the structures.

The set deliberately covers the awkward cases, not just the easy ones: a
small-molecule target that must carry a warning, a request that must be refused,
a faecal sample matrix, three different assay types.

### Step 2: a dataset prompt built from those seeds

`scripts/prompts.py` assembles the prompt Adaption generates from: the task, the
exact output schema, the rules, and as many worked examples as fit. Adaption caps
the prompt at 10,000 characters, so the builder packs examples until the budget
is reached rather than guessing. Model 1's prompt is 9,354 characters with three
examples; Model 2's is 8,603 with two.

### Step 3: Adaption generates the rows

`client.datasets.invent(...)`, with explicit taxonomy — `science.biology`,
`science.biomedical_engineering`, `science.genetics_genomics`. We learned the
taxonomy must be explicit the hard way: without it the request is rejected with
a 400 saying the prompt could not be matched to a domain.

**We wrote no training rows ourselves.** Every dataset on the account reports
`kind: invented`. The seeds are inputs to the generation prompt, not data.

### Step 4: audit the pilot before spending

Every generation starts with a 50-row pilot, about 5 credits, read by hand.

That caught two things that would have cost us hours later: the output is **CSV
with columns `enhanced_prompt` and `enhanced_completion`**, not JSONL, which is
the training column mapping; and the domain requirement above.

### Step 5: the audit that changed a model

Model 2's first dataset failed the audit:

| Check | Model 1 | Model 2, v1 | Model 2, v2 |
| --- | --- | --- | --- |
| Rows that parse as JSON | 98% | **41%** | **100%** |
| Invented equipment names | — | **41 of 62** | **0 of 14** |
| Stage field names consistent | yes | **no** | yes |

At 41% only about 615 of 1,500 rows were usable, which is below Adaption's
1,000-row training floor.

Diagnosis: the output object was too large. Seven stages with eight fields each
ran to roughly 3,500 characters and the generator kept running out of room
mid-object. Fix: remove the per-stage `inputs` array, shorten the equipment
vocabulary from 25 items to 14, and state the field names as a closed set that
must never be renamed.

Re-piloted: 100% parse, zero invented equipment. **The v1 lab-plan data is used
nowhere.** We rejected it.

That rejection is the most defensible thing in this section. We measured our own
data and threw away the half that failed.

---

## Part 2. How the models are trained

### The tool

Adaption's AutoScientist. Each iteration optimises the data, trains an adapter,
then has a judge compare its answers with the base model's on held-out prompts.
The **win rate** is the fraction the judge preferred. It adjusts hyperparameters
between iterations.

### The configuration

```python
client.autoscientist.create(
    dataset_id=...,
    model="Qwen/Qwen3.5-4B",
    training_method="instruction",      # supervised fine-tuning
    max_iterations=3,
    target_win_rate=0.9,                # stops early if reached
    augmentation_domain_rows=1200,
    augmentation_general_rows=0,        # a single-purpose model needs no general knowledge
    column_mapping={"prompt": "enhanced_prompt",
                    "completion": "enhanced_completion"},
)
```

Training is LoRA: a small adapter on top of frozen base weights, not a new model.
The output is an adapter of tens of megabytes that runs on a laptop.

### Why augmentation is in there

Adaption requires 1,000 training rows and the error message names the remedy:
"Increase your dataset or add augmentation to reach the minimum." Our large
generations were stuck in a congested queue all evening, so we trained on 100
**audited** rows expanded by Adaption's own augmentation to about 1,300.

That is a thinner foundation than 1,500 real rows and we say so.

### The problem we found, and what we did

First win rates came back **below 0.5**, meaning the judge preferred the base
model. The cause is visible in the hyperparameters AutoScientist derived:

```
n_epochs: 1.0        lora_r: 16        learning_rate: 5e-05
```

**Adaption derives one epoch whatever the dataset size** — confirmed by calling
their own `recommend_hyperparams` endpoint, which returns 1 for our dataset. A
single pass over 1,300 examples cannot teach an exact output schema. Three to
five epochs is the normal range at this scale.

So we ran a controlled test: identical base, identical data, identical
augmentation, changing only the training volume — **4 epochs, LoRA rank 32,
learning rate 1e-4**. And the watcher that launches on full-size data uses three
epochs rather than one.

Progress so far: Model 2 climbed from 0.265 to 0.409 across iterations, so the
loop is improving it. Neither has cleared 0.5 yet.

### The augmentation failure, and how we caught it

The first runs came back below 0.5 and we went looking for why. The answer was
not subtle.

Adaption's `augmentation_domain_rows` takes a small dataset and generates more
rows "in the same domain" to reach the training minimum. We gave it 100 audited
rows at 98-100% valid JSON and asked for 1,200 more. We then downloaded what it
actually produced and parsed every row:

| Dataset | Rows | Valid JSON |
| --- | --- | --- |
| `intake-v1-train` (real) | 1,500 | **99%** |
| `labplan-v2-test` (real) | 100 | **100%** |
| `intake-v1-test` **augmented** | 1,298 | **6%** |
| `labplan-v2-test` **augmented** | 1,299 | **6%** |

1,208 of 1,298 rows were not JSON at all. They were markdown prose on unrelated
subjects: ecological risk assessments of water snakes in Johannesburg, gecko
displacement indices for Dar es Salaam, essays on how much data de novo antibody
design requires. The schema was ignored, and so was the domain.

**We trained both models on 94% noise.** That is the entire explanation for win
rates of 0.32 and 0.41. The models were learning to write essays.

What we did: cancelled both runs, and retrained on the 1,500 real rows at 99%
parse with no augmentation at all.

The lesson generalises beyond this tool. Augmentation that cannot be inspected
should not be trusted, and the cost of inspecting it was one download and twenty
lines of parsing. We would not have found it from the win rate alone, because a
low number tells you something is wrong and nothing about what.

### What we will report

Whatever the win rate is on Sunday, measured and unedited.

Alongside it, our own evaluation, which is more informative because it measures
what the pipeline actually needs. Four deterministic checks on held-out rows that
anyone can re-run:

| Check | What it measures |
| --- | --- |
| `parses` | Valid JSON at all |
| `schema` | Every required field present |
| `enum_valid` | Closed-vocabulary fields hold allowed values |
| `no_invention` | Every interferent or piece of equipment in the output appeared in the input |

The baseline is already measured and it is stark: **the bare base model, given
one of our prompts with no instructions, produces no JSON at all** — on the first
test row it emitted a line of repeating digits. That is the gap the fine-tune
exists to close, and it can be demonstrated live.

---

## Questions a judge might ask

**"Did you use Adaption to make the data, or just to train?"**
Both. Every dataset reports `kind: invented`. We used Adaptive Data to generate,
augmentation to reach the training floor, and AutoScientist to train.

**"Your training data is synthetic. How do you know it is right?"**
We do not train on facts, we train on format. The facts enter elsewhere: Claude
researches with live web search, and every protein is resolved against UniProt
and the RCSB at runtime. One of our four evaluation checks measures invention
directly.

**"Why not use real lab protocols?"**
They exist and they are prose, not our schema. Converting them is itself a
generation step. Real protocols would make the plans more realistic, and that is
the honest next improvement — Adaption ingests PDFs for exactly this.

**"Why fine-tune at all when you are already calling Claude?"**
Claude does open-ended research, which is what a frontier model is for. The
fine-tunes do strict conversion, identically every time, on hardware we own. A
base 4B cannot do it at all, which is what the win rate measures.

## Reproducing any of it

```bash
python scripts/prompts.py 1               # the exact dataset prompt
python scripts/gen_dataset.py --model 1   # estimate only, spends nothing
python scripts/compare_runs.py            # every training run and its win rate
python scripts/evaluate.py --model 1 --backend local --limit 100
python scripts/demo_check.py --live       # is the whole thing working
```
