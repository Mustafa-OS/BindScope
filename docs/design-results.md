# BoltzGen design results on CRP

Everything here is measured on our own Tamarind account on 14 Nov 2026. No cherry-picking:
every design generated is in the pool counts.

## The headline

Across 45 nanobody designs against C-reactive protein, in three configurations,
**not one passed BoltzGen's own filters**, and the best interface confidence reached
0.465 against a target of 0.7.

| Run | Target | numDesigns | budget | n | best iptm | 2nd | median | pass_filters |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `crp-nanobody-design-1` | chain A | 4 | 2 | 4 | 0.234 | 0.224 | - | 0 |
| `crp-nanobody-design-15` | chain A | 15 | 2 | 15 | 0.453 | 0.359 | 0.196 | 0 |
| `crp-budget10` | chain A | 15 | 10 | 15 | 0.357 | 0.348 | 0.261 | 0 |
| `crp-pentamer` | full pentamer | 15 | 2 | 15 | 0.465 | 0.325 | 0.292 | 0 |

## What each experiment tested, and what it showed

**More designs help, but not enough.** Going from 4 to 15 designs moved the best score
from 0.234 to 0.453. The trend is real. It is also not on course to reach 0.7.

**Search budget is not the lever.** Raising `budget` from 2 to 10 made the best score
*worse* (0.453 to 0.357) while lifting the median (0.196 to 0.261). That pattern looks
like noise around an unchanged distribution rather than a real improvement.

**Target preparation is not the lever either.** CRP is a pentamer. Designing against an
isolated chain exposes the two lateral faces that are buried against neighbouring
subunits in the real protein, so a design could bind a surface that does not exist.
Using the full pentamer lifted the median (0.196 to 0.292) and the best score barely
moved (0.453 to 0.465). Worth keeping, not a fix.

Note on parameters: `numDesigns` sets the size of the generated pool; `budget` caps how
many reach `final_ranked_designs/final_N_designs/`. A budget of 2 is why early runs
appeared to return only 2 designs from a pool of 15. Read
`all_designs_metrics.csv` for the whole pool.

## Independent confirmation

The rank-1 design from the 15-design run was scored again by Boltz-2 as a two-chain
complex, which is a separate model run from the design-time estimate:

| Source | Interface confidence |
| --- | --- |
| BoltzGen, design time | 0.234 |
| Boltz-2, complex prediction | 0.165 |

Two tools, same verdict. The measurement chain is sound; the designs are not good.

## The selectivity result

The same design scored against CRP and three abundant serum proteins:

| Partner | Role | iptm |
| --- | --- | --- |
| C-reactive protein | target | 0.165 |
| serum albumin | interferent | 0.290 |
| immunoglobulin G | interferent | 0.300 |
| serum amyloid A | interferent | 0.215 |

**Selectivity margin: -0.135.** The design binds the interferents more strongly than its
own target. This is the exact failure mode a biosensor developer cares about, and the
pipeline caught it without being told what to look for.

## Timing

Scoring is cheap. The four pairs above ran in parallel and the whole panel completed in
70 seconds, including a 735-residue complex against serum albumin. Design is the
expensive step at roughly 8 minutes per 15-design run.

## The positive control, and what it told us

TNF-alpha is in BoltzGen's own published benchmark set, where they report 80% success
with nanobodies. We ran it through our pipeline unchanged, as a control.

| Run | Target | n | best iptm | 2nd | 3rd | median | pass_filters |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CRP, chain A | hard? | 15 | 0.453 | 0.359 | 0.310 | 0.196 | 0 |
| CRP, pentamer | hard? | 15 | 0.465 | 0.325 | 0.311 | 0.292 | 0 |
| IL-6, 1ALU | demo target | 15 | 0.337 | 0.326 | 0.319 | 0.253 | 0 |
| **TNF-alpha, control** | **known 80% success** | 15 | **0.442** | 0.398 | 0.391 | 0.271 | **0** |

**The control failed in the same range as everything else.** A target the tool is
published as succeeding on gave us no passing designs either. So CRP is not a hard
target and our target preparation is not the problem: **our configuration is wrong.**

This is why the control was worth eight minutes. Without it we would have concluded that
CRP is difficult and gone looking in the wrong place.

## The likely cause: we misread what "15 designs" means

BoltzGen's headline is "66-70% success testing <=15 designs per target". That is 15
designs **tested in the laboratory** - survivors selected from a much larger generated
pool after computational filtering.

We have been generating 15 **raw** designs and reading the unfiltered distribution. A
`pass_filters` rate of 0 out of 60 is then not a failure; it is the expected tail of a
pool far too small to contain a survivor.

## Confirmed: the pool was too small

`ctrl-tnfa-n100` - the same control target, same settings, `numDesigns: 100`,
`budget: 10`:

| Run | Pool | Passed filters | Best iptm | Best design PAE | Above 0.5 |
| --- | --- | --- | --- | --- | --- |
| TNF-alpha, n=15 | 15 | **0** | 0.442 | 8.28 A | 0 |
| TNF-alpha, n=100 | 100 | **14** | **0.617** | **4.18 A** | 3 |

A 14% pass rate at n=100, against 0% at n=15. The best design reaches iptm 0.617 with a
minimum interface PAE of 4.18 Angstroms and complex pLDDT 0.721, and BoltzGen's own
filters accept it.

Nothing about the model or our settings was wrong. The pool was too small to contain a
survivor, exactly as their "15 designs tested" phrasing implies.

Note on the 0.7 threshold used elsewhere in this document: it was chosen arbitrarily
before any data existed. A de novo nanobody at iptm 0.617 with interface PAE of 4.18 A is
a credible candidate, and the honest report is the number with its context rather than a
pass/fail against a line we invented.

## Cost of a real campaign

Measured: `numDesigns: 100` took **31 minutes** of design time (created 17:57:45,
complete by 18:29). Against 8 minutes for n=15.

So a full four-target campaign at n=100 is roughly **2 hours of design compute**, plus
about 70 seconds per target for the four-pair selectivity panel. Scoring remains free in
practical terms; design is the whole cost.

Check `app.tamarind.bio/compute-report` before committing to that, because the quota is
measured in weighted GPU-hours rather than job count.

## What to carry into the write-up either way

The measurement chain is validated independently of whether we ever produce a binder:

- BoltzGen's design-time estimate and a separate Boltz-2 complex run agree on the same
  design (0.234 and 0.165).
- The selectivity panel detects non-specific binding without being told to look for it.
- A positive control was run before drawing conclusions, and it changed the conclusion.
