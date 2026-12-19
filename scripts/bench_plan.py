"""The six bench steps the Prepare screen runs, built from a real run.

The frontend's buildPlan() produces a competent generic session - "add 100 uL
target to channel B" - because it has no access to the run. It does not know
the molecule is alpha/beta-gliadin, that the interferents are gamma-gliadin and
two glutenins, or that the design being tested was predicted to beat its worst
interferent by +0.370. This fills those in.

Shape is fixed by docs/api-contract.md Step 5 and the frontend breaks if it
varies, so every hard constraint is enforced here rather than trusted to a
model:

  - exactly six steps
  - measure steps carry exactly three actions, destructured positionally
  - handsOn and wait are non-negative and sum above zero, or the runway bar
    collapses to zero width and becomes unclickable
  - the four channels A-D are a frontend constant and must be referenced,
    not invented

The prose is written from the run's own values. Nothing here is generated,
so nothing here can drift.
"""

from __future__ import annotations

# Readout -> the verb and unit the frontend uses. Mirrors readoutProfiles in
# src/pages/lab/protocol.ts; a readout we do not recognise falls back to optical.
READOUTS = {
    "Optical signal": ("Read absorbance for", "a.u."),
    "Fluorescence intensity": ("Read fluorescence for", "RFU"),
    "Electrochemical signal": ("Read current for", "µA"),
}


def _readout(name: str) -> tuple[str, str]:
    return READOUTS.get(name, READOUTS["Optical signal"])


def _short(name: str, limit: int = 34) -> str:
    name = (name or "").strip()
    return name if len(name) <= limit else name[: limit - 1] + "…"


def build(run: dict, readout: str = "Optical signal",
          equipment: str = "Shared lab reader") -> list[dict]:
    """Six PlanStep objects for this run's chosen candidate."""
    spec = run.get("job_spec") or {}
    target = (spec.get("target") or {})
    target_name = target.get("name") or "the target"
    interferents = [i.get("name") for i in (spec.get("interferents") or [])
                    if i.get("name")]
    candidates = run.get("candidates") or []
    best = candidates[0] if candidates else {}
    design = best.get("design_id") or "the candidate"
    margin = best.get("selectivity_margin")
    worst = best.get("worst_interferent") or (interferents[0] if interferents else "an interferent")

    verb, unit = _readout(readout)
    # The channel-C interferent is the one the design scored closest to, not
    # whichever was listed first - that is the comparison the margin is about.
    first = worst if worst in interferents else (
        interferents[0] if interferents else "the interferent")
    others = ", ".join(n for n in interferents if n != first)

    def measure(well: str, sample: str, add: str, wait: int, why: str,
                watch: str | None = None) -> dict:
        step = {
            "short": _short(sample),
            "heading": f"Record {sample.lower()}",
            "planTitle": f"Record the {sample.lower()} in channel {well}",
            "handsOn": 1,
            "wait": wait,
            "instruction": f"Add 100 µL {add} to channel {well}.",
            "actions": [
                f"Add 100 µL {add} to channel {well}.",
                f"Incubate for {wait} min at room temperature."
                if wait != 2 else "Let the signal settle for 2 min.",
                f"{verb} channel {well} and enter the signal in {unit}.",
            ],
            "needs": [f"{sample} · 100 µL", "Fresh pipette tip", equipment],
            "why": why,
        }
        if watch:
            step["watch"] = watch
        return step

    margin_text = (f"{design} was predicted to beat {worst} by {margin:+.3f} iPTM"
                   if isinstance(margin, (int, float)) else
                   f"{design} was predicted against {worst}")

    steps = [
        {
            "short": "Confirm setup",
            "heading": "Confirm your setup",
            "planTitle": f"Confirm the setup for {design}",
            "handsOn": 2, "wait": 0,
            "instruction": "Check the bench matches this plan before you add anything.",
            "actions": [
                "Match the strip label to the sample ID.",
                f"Switch on the {equipment.lower()} and select the "
                f"{readout.lower()} readout.",
                f"Lay out buffer, {target_name} and the interferents in channel order.",
            ],
            "needs": [equipment, f"{design} binder", "Assay buffer"],
            "why": f"This session measures one thing: whether {design} responds to "
                   f"{target_name} and not to {first}"
                   + (f" or {others}" if others else "")
                   + f". {margin_text}, and that prediction is what the next four "
                     f"readings test.",
        },
        measure("A", "Assay buffer", "of assay buffer", 2,
                "The blank is the floor every other channel is read against. "
                "A drifting blank invalidates the comparison, not just this well."),
        measure("B", f"{target_name} sample", f"of the {target_name} sample", 10,
                f"This is the response the design was built for. "
                f"{design} scored {best.get('target_iptm', 0):.3f} iPTM against "
                f"{target_name} at the design stage.",
                "A signal no higher than the blank means the binder did not work, "
                "and the remaining channels will not rescue it."),
        measure("C", f"{first} sample", f"of the {first} sample", 10,
                f"{first} is the interferent {design} came closest to confusing "
                f"with {target_name}. This channel is the selectivity test, and it "
                f"is the one the whole pipeline exists to answer.",
                f"A signal here approaching channel B means {design} is not "
                f"selective, whatever its target response looks like."),
        measure("D", "Control sample", "of the control sample", 10,
                "The control separates a binder that works from a surface that "
                "sticks to everything. Without it a high target signal cannot be "
                "attributed to the binder."),
        {
            "short": "Review data",
            "heading": "Review the run",
            "planTitle": "Review the measured selectivity",
            "handsOn": 5, "wait": 0,
            "instruction": "Compare the four readings and record the measured margin.",
            "actions": [
                "Check every channel has a reading and a unit.",
                f"Subtract the blank from each channel and compare "
                f"{target_name} against {first}.",
                f"Record the measured margin next to the predicted "
                + (f"{margin:+.3f}." if isinstance(margin, (int, float)) else "value."),
            ],
            "needs": ["The four readings", "This plan"],
            "why": (
                f"The design stage predicted {margin:+.3f} for {design} against "
                f"{worst}. " if isinstance(margin, (int, float)) else ""
            ) + (
                "A measured margin at or below zero means the prediction did not "
                "hold and the design is not selective."
                if isinstance(margin, (int, float)) and margin > 0 else
                "The model predicts this design is NOT selective; a measured "
                "margin above zero would mean the prediction was wrong."
            ),
        },
    ]
    return [_guard(s, i) for i, s in enumerate(steps)]


def _guard(step: dict, index: int) -> dict:
    """Enforce what the frontend destructures positionally."""
    step["handsOn"] = max(1, int(step.get("handsOn") or 1))
    step["wait"] = max(0, int(step.get("wait") or 0))
    actions = [a for a in (step.get("actions") or []) if str(a).strip()]
    if index in (1, 2, 3, 4):
        # Bench mode reads actions[0..2] and hangs its timer on actions[1].
        while len(actions) < 3:
            actions.append("Record the reading.")
        actions = actions[:3]
    step["actions"] = actions
    step["needs"] = [n for n in (step.get("needs") or []) if str(n).strip()]
    for field in ("short", "heading", "planTitle", "instruction", "why"):
        step[field] = str(step.get(field) or "").strip()
    return step


if __name__ == "__main__":
    import json
    import sys
    from pathlib import Path

    run_path = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if not run_path or not run_path.exists():
        raise SystemExit("usage: python scripts/bench_plan.py data/runs/<id>.json")
    plan = build(json.loads(run_path.read_text()))
    print(f"  {len(plan)} steps")
    for s in plan:
        print(f"\n  {s['short']}  ({s['handsOn']}m hands-on, {s['wait']}m wait, "
              f"{len(s['actions'])} actions)")
        print(f"    {s['instruction']}")
        print(f"    why: {s['why'][:140]}")
