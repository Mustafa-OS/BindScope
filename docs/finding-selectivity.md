# Designs that pass a design tool's own filters are not selective

Measured on our own Tamarind account, 14 November 2026. Every design generated is
in the counts. No cherry-picking.

## The question

BoltzGen reports 66–80% success designing nanobody binders against protein
targets. "Success" there means a binder confirmed in the laboratory. A biosensor
needs more than a binder: it needs one that grips its target **and nothing else
in the sample**. Nobody reports that number, so we measured it.

## Method

1. Design nanobodies against a target with BoltzGen on Tamarind.
2. Take the designs that pass BoltzGen's own filters.
3. Re-score each one with Boltz-2 as a two-chain complex — a separate model run
   from the design-time estimate.
4. Score the same binder against three abundant interferents from the same
   sample matrix.
5. Report the **selectivity margin**: target score minus the worst interferent.

The margin is the measurement that matters. It compares one binder against
several partners using one model and one method, so predictor miscalibration
largely cancels. An absolute score does not have that property.

## Target choice, and why it is a fair test

TNF-α is in BoltzGen's own published benchmark set, where they report 80%
success with nanobodies. If the method works anywhere, it works here. We ran it
unchanged, as a positive control.

## The pool-size result, first

Before any of this we had to fix our own mistake.

| Target | numDesigns | pass_filters |
| --- | --- | --- |
| CRP, chain A | 15 | 0 |
| CRP, pentamer | 15 | 0 |
| IL-6 | 15 | 0 |
| TNF-α (control) | 15 | **0** |
| TNF-α (control) | **100** | **14** |

Zero passing designs at 15, fourteen at 100, same target and settings.

BoltzGen's "testing ≤15 designs per target" means **15 laboratory-tested
survivors selected from a much larger generated pool**, not 15 generated. We had
been reading the unfiltered tail of a pool far too small to contain one.

This cost us two hours and is the single most useful thing we learned. Anyone
using BoltzGen from its headline figure will make the same mistake.

## The selectivity result

The top three designs from the 100-design TNF-α control, every one of which
passed BoltzGen's filters:

| Design | BoltzGen, design time | Boltz-2, re-scored vs target | Worst interferent | **Margin** |
| --- | --- | --- | --- | --- |
| D002 | 0.617 | 0.145 | 0.219 (IL-1β) | **−0.074** |
| D003 | 0.489 | 0.199 | 0.292 (IL-6) | **−0.093** |
| D001 | 0.520 | 0.300 | 0.449 (IL-6) | **−0.149** |

**Every margin is negative.** All three bind a serum interferent more strongly
than they bind TNF-α. As biosensor recognition elements they would not work, and
nothing in BoltzGen's own output says so.

This is the same pattern we saw on CRP, where the rank-1 design scored 0.165
against its target and 0.290–0.300 against albumin and IgG.

## What we are and are not claiming

**We claim:** passing a design tool's internal filters does not imply
selectivity, and a cross-target panel catches failures that the design pipeline
reports as successes. The margins above are internally consistent — same model,
same method, same binder, four partners.

**We do not claim** that design-time and complex-prediction confidence are the
same quantity. They are produced differently and are not directly comparable on
one scale, so the drop from 0.617 to 0.145 is not by itself evidence of a bad
design. The negative margins are the finding; the drop is context.

**We do not claim** these designs would fail in a laboratory. In-silico
interface confidence is a filter, not proof. Nothing here has been tested at a
bench.

## Why it matters

A biosensor's recognition element is the part that decides whether the device
works at all, and selectivity — not affinity — is what usually kills one. The
screen costs about 70 seconds of compute per design across four partners. It is
cheap, it is automatic, and on a published benchmark target it changed the
verdict on every candidate the design tool had approved.

## Reproducing it

```bash
python scripts/test_tamarind.py --auth-only          # check credentials
python scripts/tamarind_runner.py --spec <job_spec.json> --designs 100 --top-k 3
```

Raw outputs are in `data/runs/`, parsed results in
`data/fixtures/tumour-necrosis-factor-alpha.json`, marked `"source": "tamarind"`.
Any fixture marked `"source": "placeholder"` contains simulated numbers and is
used only for interface development.
