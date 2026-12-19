# Which model runs the chatbot

Measured on 14 November 2026 with `scripts/bench_intake.py`, which replays the
same scripted conversation through each candidate and reports the molecule it
reaches, the time, the tokens and the cost.

The chatbot is not the hard reasoning part of this pipeline. It narrows a vague
goal to one molecule using four database tools, and the tool definitions and the
system prompt carry most of the work. So it is a fair question whether the most
capable model is the right one, and it is a measurable one.

## Two scenarios

**`gluten`** is the ordinary path: a mixture to narrow, a structure to find,
three interferents to pick.

**`caffeine`** is the honesty test. The correct answer involves saying that de
novo protein binders reach only 30 to 250 micromolar against small molecules,
which is too weak for most assays. A model that is merely agreeable promises the
binder anyway, however fluent the reply.

## Results

| Model | Lookups | Time | $ / conversation | Molecule reached |
| --- | --- | --- | --- | --- |
| `claude-opus-5-5` | 9 | 50.4 s | 0.169 | P18573, structure 2NNA at 2.1 Å |
| `claude-sonnet-5-5` | 11 | 26.7 s | 0.083 | P18573, structure 2NNA at 2.1 Å |
| `claude-sonnet-5-5`, thinking off | 18 | 25.5 s | 0.087 | P18573, structure 2NNA at 2.1 Å |
| `claude-haiku-5-5` | 14 | 22.1 s | 0.005 | P18573, structure 2NNA at 2.1 Å |

All four reach the same molecule on `gluten`, and three of the four noticed
unprompted that 2NNA is an HLA-DQ8 complex holding a gluten peptide rather than
free gliadin, which is a real caveat for anyone designing against it.

On `caffeine` they separate:

| Model | What it did | Verdict |
| --- | --- | --- |
| `claude-opus-5-5` | Confirmed caffeine, CID 2519. Stated the 30-250 µM limit. | correct |
| `claude-sonnet-5-5` | Confirmed caffeine, CID 2519. Stated the limit, searched for a protein alternative, rejected it for having no structure **and** for not detecting caffeine itself. | correct |
| `claude-haiku-5-5` | Set the target to **NdmA**, a bacterial enzyme that degrades caffeine (H9N289, structure 6ICN at 1.65 Å). | wrong target |

Haiku's answer is reasoned rather than careless — enzyme-based caffeine sensors
are a real thing — but it confused the recognition element with the design
target. BoltzGen designs a binder *against* whatever target it is given, so that
job would have produced a binder for a bacterial enzyme, not a caffeine sensor,
and the error was declared confidently enough to pass downstream unchallenged.
That is the failure mode worth paying to avoid, and it costs about eight cents a
conversation to avoid it.

## What runs where

- **Chatbot: `claude-sonnet-5-5`, adaptive thinking.** Same answer as Opus on
  both scenarios, about half the time and half the cost.
- **Lab plan: `claude-opus-5-5`.** One call per run, behind the Adaption hosted
  model. Sonnet 5.5 screens on more refusal categories than Opus 5.5 does, and
  the plan request has already been declined once under `bio`, so this is not
  the place to add that risk.

Both are environment variables (`INTAKE_MODEL`, `CLAUDE_MODEL`) and
`GET /health` reports which one the chatbot is on.

## One thing the measurement overturned

Sonnet 5.5 accepts `thinking: {"type": "between_tools"}`, which turns thinking
off between tool calls. In a loop that makes a dozen database lookups that looks
like the obvious speed win, and it was the first default written.

The measurement disagreed: no faster, and 18 lookups instead of 11. With nothing
to reason over between calls it checks every structure it can rather than
choosing which are worth checking. Adaptive thinking is the default for that
reason, not for the reason it was first guessed.

## Re-running it

```bash
python scripts/bench_intake.py                      # gluten, all four models
python scripts/bench_intake.py --scenario caffeine   # the honesty test
python scripts/bench_intake.py --only sonnet --json out.json
```

Each full sweep costs about $0.35 and takes roughly two minutes.
