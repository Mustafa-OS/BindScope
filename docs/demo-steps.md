# The demo, step by step

Exactly what to click, what to type, and what to say. Roughly 5 minutes.

**Before you start:** Electron open, backend up. Check the footer says
*Live backend · Synced*.

---

## Step 1 — Projects screen

**Do:** nothing yet. Just let them look.

**Say:**
> These are five protein targets. For each one we designed binders and tested
> whether they're selective. Read the second line — two of them produced
> nothing usable, and the app says so.

---

## Step 2 — Start a new one

**Click:** `New +` (top right)

**Type exactly:**
```
I want to detect gluten in bread for a customer with coeliac disease
```

**Press:** ⌘ + Enter

**Say while it runs (takes ~25 seconds):**
> It's searching UniProt and the protein structure database right now. No web
> search — only official databases, so every ID on screen can be checked by
> anyone.

---

## Step 3 — The identify result

**Wait for:** "Research complete · Worked for 24s · 16 database lookups"

**Point at the card:** Alpha/beta-gliadin MM1 · P18573 · 2NNA at 2.1 Å

**Say:**
> Gluten isn't one molecule, it's a mixture. It narrowed that to alpha-gliadin,
> which is the one that matters for coeliac disease. It checked ten of them and
> only this one has a real experimental structure — the other nine were
> rejected by the tool, not the model, because you can't design a binder
> without a structure.

**If you have time, click "Read full update"** and point at the caveats:
> It told us unprompted that this structure is the gluten peptide bound to an
> immune receptor, not the free protein. And that baking changes the protein.
> Nobody asked it for either of those.

---

## Step 4 — Design

**Click:** `Design binders →`

**Wait:** a few seconds. Scroll down.

**Point at:** "Generating candidates — 15 designs requested · real Tamarind output"

**Say:**
> That's BoltzGen on Tamarind, actually run. Then Boltz-2 scored each design
> against the target and against three interferents — proteins in bread that
> the binder might confuse it with.

**Point at the ranking:** D001 **0.37** · D004 **0.01** · D002 **−0.04**

**Say:**
> That number is the selectivity margin. Positive means it prefers the target.
> Negative means it binds the wrong thing harder. Three of these five are
> negative — and all five passed BoltzGen's own quality filters first. That's
> the gap we're filling.

---

## Step 5 — The comparison that sells it

**Click:** `View candidates →`, then the back arrow to Projects.

**Open:** `Bet v 1` → look at D001 → **scroll to Evidence**

**Say:**
> Birch pollen. 73 out of 100 on the target, 14 and 15 and 26 on the three
> things it might confuse it with. That's a clean result.

**Go back. Open:** `Interleukin-6` → **scroll to Evidence**

**Say:**
> Same pipeline, opposite answer. Every design here binds an interferent harder
> than the target. BoltzGen made ten and none passed its own filters. The
> honest answer for this target is "no usable binder", and the app says that
> instead of ranking five bad ones.

**This contrast is the whole project. Spend the most time here.**

---

## Step 6 — The lab plan

**Open any project → click `Prepare` in the top right stage bar.**

**Which project matters here.** The five seeded ones already hold their plan, so
Prepare fills instantly — use one of those if you are short of time or on
camera. On the project you created in step 2 the model starts writing the plan
the moment ranking finishes, about two seconds in, and takes roughly a minute.
While it writes, the chip reads **"Writing plan…"** and the screen fills itself
in when the plan lands. You do not need to reload, and you do not need to wait
on this screen: talk through the candidates and it will be ready when you
arrive.

**Point at:** "From DNA to tested protein · 7 stages · 10d 6h planned"

**Say:**
> This is our own fine-tuned model, running on this laptop — not an API. It
> takes the design and writes the plan to make it and test it. Seven stages,
> and it separates hands-on work from waiting.

**If asked what model:** Qwen3.5-4B, fine-tuned through Adaption, 0.6957 win
rate against the base model. (See demo-brief.md §3 before claiming more.)

---

## Step 7 — The experiment

**Click:** `Start test demo` (bottom right)

You get six steps. Here is exactly what to do at each.

### Step 1 of 6 — Confirm setup
**Do:** nothing to type. **Click** `Save & next step`.
**Say:** > Four channels: a blank, the target, the interferent, and a control.

### Step 2 of 6 — Assay buffer (channel A, the blank)
**Click:** `Use example reading` — it fills **0.31**
**Click:** `Save & next step`

### Step 3 of 6 — the target sample (channel B)
**Click:** `Use example reading` — fills **1.24**
**Click:** `Save & next step`
**Say:** > That's the target responding. Four times the blank.

### Step 4 of 6 — the interferent (channel C)
**Click:** `Use example reading` — fills **0.53**
**Click:** `Save & next step`
**Say:**
> This is the one that matters. Channel C isn't a random interferent — it's the
> one this design scored closest to. If it lit up here, the design would be
> useless.

### Step 5 of 6 — Control (channel D)
**Click:** `Use example reading` — fills **0.32**
**Click:** `Save & next step`

### Step 6 of 6 — Review
**Click:** `Save & next step` / `Finish`

> If `Use example reading` isn't visible, type the numbers by hand:
> **0.31, 1.24, 0.53, 0.32**.

---

## Step 8 — Results

**Point at the headline:** "Target response is 4.2× the interferent response"

**Say:**
> Four times more signal from the target than the interferent. That's what the
> design predicted, and this is how you'd check it at a bench.

**Then immediately, before anyone asks:**
> This screen is simulated — it says so. No experiment has been run. Everything
> before this screen is real: the database lookups, the designs, the scores.

**Do not skip that sentence.** Saying it first is much stronger than being
caught.

---

## If something goes wrong

| Problem | Do |
| --- | --- |
| Prepare says "Writing plan…" | the model is writing it; it lands on its own in about a minute, no reload |
| Prepare says "no model plan yet" | the run finished without one — open one of the five seeded projects |
| Candidates look like demo data | that project has no run — go back and open one of the five |
| Chat is slow | it is doing live database lookups; say so |
| Anything is broken | open **Bet v 1** and talk through it — it needs no live calls |

## The one-sentence version

> We take a vague request, narrow it to one molecule using only official
> databases, design binders, and then test whether they're actually selective —
> which is the step everyone skips, and it fails more often than it works.
