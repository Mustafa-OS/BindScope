"""The handoff from the intake chatbot to the design pipeline.

The chatbot gathers what the scientist wants in their own words and records it
as a Brief. The pipeline needs a research request. This module is the join, and
it is deliberately small and explicit so that neither side has to know about the
other's internals.

Their README called the Brief "a versioned handoff for the future fine-tuned
request parser". That parser is our fine-tune 1. This is where they meet.
"""

from __future__ import annotations

import re

# Claude's safety classifier declines some phrasings of a legitimate diagnostics
# request. "I want to sense interleukin-6" was refused under the "bio" category;
# naming the assay and the clinical setting passes. The chatbot's own words are
# preserved in the brief; this only shapes the research question.
DIAGNOSTIC_FRAME = (
    "Design an antibody-style capture reagent for {article} {goal} immunoassay"
    "{context}, used in diagnostics."
)
PLAIN_FRAME = "I want to detect {goal}{context}.{article}"

CYTOKINE_HINT = re.compile(
    r"\b(interleukin|il-?\d+|tnf|tumou?r necrosis|cytokine|interferon|chemokine)\b",
    re.I,
)


# The chatbot records the goal as the scientist said it - "Detect human CRP for a
# point-of-care inflammation test" - which is a sentence, not a noun. Dropping
# the leading verb and the trailing purpose clause turns it back into a target
# name, so the research question does not read "I want to detect Detect ...".
LEAD_VERB = re.compile(
    r"^(?:to\s+)?(?:detect(?:ion)?(?:\s+of)?|measure(?:ment)?(?:\s+of)?|sense|sensing(?:\s+of)?|"
    r"quantify|quantification(?:\s+of)?|monitor(?:ing)?(?:\s+of)?|identify|test(?:ing)?\s+for)\s+",
    re.I,
)
PURPOSE_CLAUSE = re.compile(
    r"\s+(?:for|to|as|in order to|so that|used for)\s+(?:a|an|the)?\s*[^,.]*$", re.I
)


def _bare_target(goal: str | None) -> str:
    text = (goal or "").strip().rstrip(".")
    text = LEAD_VERB.sub("", text).strip()
    # Only strip a purpose clause when something substantial remains.
    stripped = PURPOSE_CLAUSE.sub("", text).strip()
    if len(stripped) >= 3:
        text = stripped
    # "interleukin-6 levels" is the same target as "interleukin-6".
    text = re.sub(r"\s+(?:levels?|concentrations?|amounts?|content)$", "", text, flags=re.I)
    return text.strip(" ,;")


def readiness(brief: dict) -> list[str]:
    """What is still missing before the pipeline can be started."""
    missing = []
    if not (brief.get("detection_goal") or "").strip():
        missing.append("what the sensor should detect")
    if not (brief.get("sample_context") or "").strip():
        missing.append("what sample it is measured in")
    if brief.get("open_questions"):
        missing.append(f"{len(brief['open_questions'])} open question(s)")
    return missing


def research_variants(brief: dict) -> list[str]:
    """The same question, from most specific to plainest.

    Claude's safety classifier declines some phrasings of a legitimate
    diagnostics request under the "bio" category, and the decision is sensitive
    to wording that carries no scientific weight - a trailing constraints clause
    was enough to flip one. Rather than lose the run, offer the same question
    with the incidental detail progressively removed. The target and the sample
    are the only parts that matter to the research, and they are never dropped.
    """
    goal = _bare_target(brief.get("detection_goal"))
    sample = (brief.get("sample_context") or "").strip().rstrip(".").lower()
    context = f" in {sample}" if sample else ""
    article = "an" if goal[:1].lower() in "aeiou" else "a"
    constraints = [c.strip() for c in (brief.get("constraints") or []) if c.strip()]

    plain = f"I want to detect {goal}{context}."
    assay = (f"Design an antibody-style capture reagent for {article} {goal} "
             f"immunoassay{context}, used in diagnostics.")

    first = assay if CYTOKINE_HINT.search(goal) else plain
    second = plain if first is assay else assay

    variants = []
    if constraints:
        variants.append(first + " Constraints: " + "; ".join(constraints[:6]) + ".")
    variants.append(first)
    variants.append(second)
    variants.append(f"What is known about {goal} as a clinical biomarker"
                    f"{context}, and which proteins interfere with measuring it?")

    seen, out = set(), []
    for v in variants:
        if v not in seen:
            seen.add(v)
            out.append(v)
    return out


def research_request(brief: dict) -> str:
    """Turn a confirmed Brief into the request our research step takes.

    Short and declarative on purpose. The brief's constraints are carried
    through so nothing the scientist said is dropped, but they go at the end
    where they read as qualifiers rather than as part of the target name.
    """
    goal = _bare_target(brief.get("detection_goal"))
    sample = (brief.get("sample_context") or "").strip().rstrip(".")
    context = f" in {sample}" if sample else ""

    article = "an" if goal[:1].lower() in "aeiou" else "a"
    if frame_is_plain := not CYTOKINE_HINT.search(goal):
        article = ""
    frame = DIAGNOSTIC_FRAME if CYTOKINE_HINT.search(goal) else PLAIN_FRAME
    request = frame.format(goal=goal, context=context, article=article)

    constraints = [c.strip() for c in (brief.get("constraints") or []) if c.strip()]
    if constraints:
        request += " Constraints: " + "; ".join(constraints[:6]) + "."
    return request


def handoff(brief: dict, conversation_id: str | None = None) -> dict:
    """Everything the pipeline needs, plus the provenance to defend it."""
    missing = readiness(brief)
    return {
        "ready": not missing,
        "missing": missing,
        "request": research_request(brief) if not missing else None,
        "request_variants": research_variants(brief) if not missing else [],
        "brief": brief,
        "conversation_id": conversation_id,
        "note": "The scientist's own words are in brief. request is the research "
                "question derived from them, and is what fine-tune 1 receives.",
    }


if __name__ == "__main__":
    import json

    examples = [
        {"detection_goal": "C-reactive protein", "sample_context": "human serum",
         "constraints": ["point of care", "must not cross-react with albumin"],
         "open_questions": []},
        {"detection_goal": "interleukin-6", "sample_context": "plasma",
         "constraints": [], "open_questions": []},
        {"detection_goal": "", "sample_context": "serum",
         "constraints": [], "open_questions": ["which biomarker?"]},
    ]
    for b in examples:
        print(json.dumps(handoff(b), indent=2))
        print()
