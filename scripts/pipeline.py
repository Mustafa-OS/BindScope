"""The deterministic middle of the pipeline.

Nothing here is a model. Model 1 produces a job spec, Tamarind produces scores,
and this module turns those into candidates, a selectivity table and a ranking that
a judge can follow line by line.

Run it with no arguments for a self-test on worked numbers.
"""

from __future__ import annotations

import json
import sys
from dataclasses import dataclass, field, asdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Model 1's training data drifted on this field, so we close the set here rather
# than trusting whatever the model emits.
VALID_TARGET_TYPES = {"protein", "small_molecule"}
PROTEINISH = {"protein_complex", "glycoprotein", "peptide", "peptide_hormone",
              "peptide_precursor", "neuropeptide", "peptide_aggregate",
              "serine protease", "enzyme", "cytokine", "antibody"}

VALID_MODALITIES = {"nanobody", "mini_protein", "peptide", "small_molecule_binder"}
VALID_ASSAYS = {"sandwich ELISA", "competitive ELISA",
                "bio-layer interferometry", "surface plasmon resonance"}

# Advisory only. These label a candidate; they never decide the ranking.
DEFAULT_CRITERIA = {"min_iptm_target": 0.7,
                    "max_iptm_interferent": 0.5,
                    "min_selectivity_margin": 0.2}


# --------------------------------------------------------------------------
# Normalising what Model 1 gives us
# --------------------------------------------------------------------------

def normalise_job_spec(spec: dict) -> tuple[dict, list[str]]:
    """Coerce a model-written job spec into something the pipeline can execute.

    Returns the cleaned spec and a list of the repairs made, so the UI can show
    honestly where the model needed correcting.
    """
    spec = json.loads(json.dumps(spec))  # deep copy
    repairs: list[str] = []

    target = spec.setdefault("target", {})
    raw_type = str(target.get("type", "")).lower().strip()
    if raw_type not in VALID_TARGET_TYPES:
        if raw_type in PROTEINISH or target.get("uniprot"):
            target["type"] = "protein"
        elif target.get("smiles") or target.get("pubchem_cid"):
            target["type"] = "small_molecule"
        else:
            target["type"] = "protein"
        repairs.append(f"target.type {raw_type!r} -> {target['type']!r}")

    modality = spec.get("modality")
    if modality not in VALID_MODALITIES:
        fallback = ("small_molecule_binder" if target["type"] == "small_molecule"
                    else "nanobody")
        repairs.append(f"modality {modality!r} -> {fallback!r}")
        spec["modality"] = fallback

    assay = spec.get("validation_assay")
    if assay not in VALID_ASSAYS:
        fallback = ("competitive ELISA" if target["type"] == "small_molecule"
                    else "sandwich ELISA")
        repairs.append(f"validation_assay {assay!r} -> {fallback!r}")
        spec["validation_assay"] = fallback

    interferents = spec.get("interferents") or []
    if len(interferents) > 3:
        repairs.append(f"trimmed {len(interferents)} interferents to 3")
        interferents = interferents[:3]
    spec["interferents"] = interferents
    if len(interferents) < 3:
        repairs.append(f"only {len(interferents)} interferents given; "
                       f"selectivity panel will be smaller")

    try:
        n = int(spec.get("n_designs") or 0)
    except (TypeError, ValueError):
        n = 0
    if not spec.get("refused") and not 1 <= n <= 50:
        repairs.append(f"n_designs {spec.get('n_designs')!r} -> 15")
        n = 15
    spec["n_designs"] = n

    criteria = spec.get("success_criteria")
    if not isinstance(criteria, dict):
        criteria = {}
    for key, value in DEFAULT_CRITERIA.items():
        if not isinstance(criteria.get(key), (int, float)):
            criteria[key] = value
            repairs.append(f"success_criteria.{key} defaulted to {value}")
    spec["success_criteria"] = criteria

    spec["refused"] = bool(spec.get("refused"))
    return spec, repairs


# --------------------------------------------------------------------------
# Candidates and selectivity
# --------------------------------------------------------------------------

@dataclass
class Candidate:
    design_id: str
    sequence: str
    modality: str
    target_iptm: float
    target_confidence: float | None = None
    interferents: list[dict] = field(default_factory=list)
    selectivity_margin: float = 0.0
    worst_interferent: str | None = None
    flags: list[str] = field(default_factory=list)
    # Whether a second structure predictor scored the same complex, and whether
    # it agreed. Empty when only one predictor ran.
    agreement: dict = field(default_factory=dict)
    # The design's own predicted complex, when the scoring job returned one.
    # Empty means the interface should fall back to the target structure and
    # say so rather than implying this picture is the design.
    structure: dict = field(default_factory=dict)

    @property
    def length(self) -> int:
        return len(self.sequence)

    def to_dict(self) -> dict:
        d = asdict(self)
        d["length"] = self.length
        return d


def build_candidate(design_id: str, sequence: str, modality: str,
                    target_scores: dict, interferent_scores: list[dict],
                    criteria: dict | None = None) -> Candidate:
    """Combine one design's Boltz-2 results into a scored candidate.

    target_scores:       {"iptm": float, "confidence": float}
    interferent_scores:  [{"name": str, "iptm": float}, ...]
    """
    criteria = {**DEFAULT_CRITERIA, **(criteria or {})}

    target_iptm = float(target_scores.get("iptm", 0.0))
    interferents = [{"name": s["name"], "iptm": float(s.get("iptm", 0.0))}
                    for s in interferent_scores]

    if interferents:
        worst = max(interferents, key=lambda s: s["iptm"])
        margin = round(target_iptm - worst["iptm"], 4)
        worst_name = worst["name"]
    else:
        margin, worst_name = 0.0, None

    flags: list[str] = []
    if target_iptm >= criteria["min_iptm_target"]:
        flags.append("binds_target")
    else:
        flags.append("weak_target_binding")

    if interferents:
        if margin >= criteria["min_selectivity_margin"]:
            flags.append("selective")
        elif margin > 0:
            flags.append("marginal_selectivity")
        else:
            flags.append("not_selective")

        if any(s["iptm"] > criteria["max_iptm_interferent"] for s in interferents):
            flags.append("interferent_above_threshold")
    else:
        flags.append("selectivity_untested")

    return Candidate(
        design_id=design_id,
        sequence=sequence,
        modality=modality,
        target_iptm=round(target_iptm, 4),
        target_confidence=target_scores.get("confidence"),
        interferents=interferents,
        selectivity_margin=margin,
        worst_interferent=worst_name,
        flags=flags,
    )


def rank(candidates: list[Candidate]) -> list[Candidate]:
    """Best first, on measured quantities only.

    Deliberately threshold-independent. An absolute iPTM cut-off is an invented
    number, and re-scoring a de novo binder with a structure predictor is a weak
    proxy for whether it really binds. The selectivity margin compares the same
    binder against target and interferents, so predictor miscalibration largely
    cancels - it is the most trustworthy number we have. Raw target score breaks
    ties. The flags remain as advisory labels and play no part in the ordering.
    """
    return sorted(
        candidates,
        key=lambda c: (c.selectivity_margin, c.target_iptm),
        reverse=True,
    )


def selectivity_table(candidates: list[Candidate]) -> dict:
    """The structure the UI renders as the headline result."""
    names: list[str] = []
    for c in candidates:
        for s in c.interferents:
            if s["name"] not in names:
                names.append(s["name"])
    return {
        "interferents": names,
        "rows": [
            {
                "design_id": c.design_id,
                "target_iptm": c.target_iptm,
                "interferent_iptm": [
                    next((s["iptm"] for s in c.interferents if s["name"] == n), None)
                    for n in names
                ],
                "selectivity_margin": c.selectivity_margin,
                "flags": c.flags,
            }
            for c in candidates
        ],
    }


def _as_list(value) -> list:
    """Models return a list, a string, None, or a dict where a list belongs.
    The UI renders these with .map, so one wrong shape blanks the whole page."""
    if value is None:
        return []
    if isinstance(value, list):
        return value
    if isinstance(value, str):
        parts = [p.strip() for p in value.replace(";", "\n").split("\n")]
        return [p for p in parts if p]
    if isinstance(value, dict):
        return list(value.values())
    return [value]


def normalise_protocol(protocol: dict) -> tuple[dict, list[str]]:
    """Coerce a model-written lab plan into the shape the interface expects.

    Same job as normalise_job_spec, for the other model. A fallback model that
    writes safety_notes as a paragraph instead of a list is not wrong enough to
    reject, but it is wrong enough to crash a React render, so it is repaired.
    """
    if not isinstance(protocol, dict):
        return {"stages": [], "controls": [], "safety_notes": []}, [
            f"lab plan was {type(protocol).__name__}, not an object"]

    protocol = json.loads(json.dumps(protocol))
    repairs: list[str] = []

    for field in ("controls", "safety_notes"):
        before = protocol.get(field)
        fixed = _as_list(before)
        if not isinstance(before, list):
            repairs.append(f"{field} was {type(before).__name__}, coerced to a list")
        protocol[field] = [str(x) for x in fixed]

    stages = _as_list(protocol.get("stages"))
    if not isinstance(protocol.get("stages"), list):
        repairs.append("stages was not a list")
    clean_stages = []
    for i, stage in enumerate(stages, 1):
        if not isinstance(stage, dict):
            repairs.append(f"stage {i} was not an object, dropped")
            continue
        stage = dict(stage)
        stage["n"] = stage.get("n") or stage.get("stage_number") or i
        stage["name"] = str(stage.get("name") or stage.get("stage_name")
                            or f"Stage {i}")
        for field in ("equipment", "consumables"):
            before = stage.get(field)
            stage[field] = [str(x) for x in _as_list(before)]
            if not isinstance(before, list):
                repairs.append(f"stage {i} {field} coerced to a list")
        for field, default in (("duration_hours", 0), ("wait_days", 0)):
            value = stage.get(field, stage.get(field.split("_")[0]))
            try:
                stage[field] = float(value)
            except (TypeError, ValueError):
                stage[field] = default
                if value is not None:
                    repairs.append(f"stage {i} {field} {value!r} was not a number")
        stage["checkpoint"] = str(stage.get("checkpoint")
                                  or stage.get("observable_checkpoint") or "").strip()
        # The interface shows a plan only when every stage carries a name and an
        # observable checkpoint, and drops the whole plan otherwise. An empty one
        # has not come back yet, but losing a good six-stage plan to a seventh
        # blank field is not a risk worth carrying.
        if not stage["checkpoint"]:
            stage["checkpoint"] = "No checkpoint was returned for this stage; " \
                                  "decide what observation ends it before starting."
            repairs.append(f"stage {i} had no observable checkpoint")
        clean_stages.append(stage)
    protocol["stages"] = clean_stages

    for field in ("design_id", "goal", "skill_level", "containment",
                  "validation_assay"):
        if protocol.get(field) is not None:
            protocol[field] = str(protocol[field])

    try:
        protocol["total_working_days"] = int(protocol.get("total_working_days") or 0)
    except (TypeError, ValueError):
        protocol["total_working_days"] = 0

    return protocol, repairs


def ensure_interferents(protocol: dict, spec: dict) -> list[str]:
    """Make sure the interferent stage actually names the interferents.

    Stage 6 is the only place selectivity gets tested at the bench, so a plan
    that does not name what to test against is not a plan - it is the step that
    makes this pipeline different from "design a binder". The training data
    states the rule, but the shipped adapter trained for 88 steps and does not
    reliably follow it, so repair rather than hope.

    Returns a list of repairs made, in the same style as the other repairs.
    """
    repairs: list[str] = []
    names = [str(i.get("name", "")).strip()
             for i in (spec.get("interferents") or []) if i.get("name")]
    if not names:
        return repairs
    stages = protocol.get("stages")
    if not isinstance(stages, list) or len(stages) < 6:
        return repairs

    stage = stages[5]
    if not isinstance(stage, dict):
        return repairs
    blob = json.dumps(stage, ensure_ascii=False).lower()
    missing = [n for n in names if n.lower() not in blob]
    if not missing:
        return repairs

    consumables = stage.get("consumables")
    if not isinstance(consumables, list):
        consumables = [consumables] if consumables else []
    stage["consumables"] = consumables + missing
    stage["checkpoint"] = (
        f"Signal for {', '.join(names)} stays near background while the target "
        f"signal is above it.")
    repairs.append("stage 6 did not name " + ", ".join(missing)
                   + "; added to its consumables and checkpoint")
    return repairs


def tie_plan_to_prediction(protocol: dict, candidate) -> list[str]:
    """Make the last stage test the number the design stage predicted.

    This is the join between the two halves of the pipeline, and the model does
    not make it on its own: it writes a sensible generic protocol and never
    mentions the selectivity margin Boltz-2 computed. Without this the plan is
    "make the protein and run an ELISA" rather than "check whether the
    prediction holds", which is the only reason the design stage was run.

    So the analysis stage states the predicted margin, the design it belongs to
    and the interferent it was measured against, and asks for the measured
    value back. That is what closes the loop.
    """
    repairs: list[str] = []
    stages = protocol.get("stages")
    if not isinstance(stages, list) or len(stages) < 7 or candidate is None:
        return repairs

    margin = getattr(candidate, "selectivity_margin", None)
    design = getattr(candidate, "design_id", None)
    worst = getattr(candidate, "worst_interferent", None)
    iptm = getattr(candidate, "target_iptm", None)
    if margin is None or design is None:
        return repairs

    stage = stages[6]
    if not isinstance(stage, dict):
        return repairs

    against = f" against {worst}" if worst else ""
    context = (f" (target iPTM {iptm:.3f})"
               if isinstance(iptm, (int, float)) else "")
    # Which measurement would contradict the prediction depends on its sign.
    # Saying "at or below zero means the prediction failed" is right when the
    # model predicted selectivity and backwards when it predicted the design is
    # not selective - as it does for every TNF-alpha design - because there a
    # negative measurement confirms the prediction instead of refuting it.
    if margin > 0:
        verdict = ("A measured margin at or below zero means the prediction "
                   "did not hold and the design is not selective.")
    else:
        verdict = ("The model predicts this design is NOT selective. A measured "
                   "margin above zero would mean the prediction was wrong; at or "
                   "below zero it is confirmed and the design should not be "
                   "taken further.")
    stage["checkpoint"] = (
        f"The measured selectivity margin for {design} is recorded next to the "
        f"predicted {margin:+.3f}{against}{context}. {verdict}"
    )
    repairs.append(f"stage 7 now tests the predicted margin {margin:+.3f} "
                   f"for {design}")
    return repairs


def check_protocol(protocol: dict, spec: dict, candidate: Candidate) -> list[str]:
    """Catch a lab plan that drifted away from the run it is supposed to describe.

    The stand-in model has been seen inventing its own interferent names, which
    would put a plan on screen that contradicts the selectivity table beside it.
    """
    problems: list[str] = []

    expected = {str(i.get("name", "")).lower() for i in spec.get("interferents", [])}
    text = json.dumps(protocol).lower()
    missing = [n for n in expected if n and n not in text]
    if missing:
        problems.append("lab plan does not mention: " + ", ".join(sorted(missing)))

    if protocol.get("design_id") != candidate.design_id:
        problems.append(
            f"lab plan is for {protocol.get('design_id')!r}, "
            f"not the selected {candidate.design_id!r}"
        )

    if protocol.get("validation_assay") != spec.get("validation_assay"):
        problems.append(
            f"lab plan assay {protocol.get('validation_assay')!r} does not match "
            f"the spec's {spec.get('validation_assay')!r}"
        )

    stages = protocol.get("stages") or []
    if len(stages) != 7:
        problems.append(f"expected 7 stages, got {len(stages)}")

    return problems


def model2_input(spec: dict, candidate: Candidate) -> dict:
    """Exactly the shape fine-tune #2 was trained on."""
    return {
        "job_spec": {
            "target": spec["target"],
            "sample_context": spec.get("sample_context"),
            "modality": spec["modality"],
            "validation_assay": spec["validation_assay"],
            "interferents": [{"name": i.get("name")} for i in spec["interferents"]],
        },
        "candidate": {
            "design_id": candidate.design_id,
            "modality": candidate.modality,
            "length": candidate.length,
            "target_iptm": candidate.target_iptm,
            "selectivity_margin": candidate.selectivity_margin,
            "flags": candidate.flags,
            # Repeated here because the stand-in otherwise substitutes its own.
            "interferents_tested": [s["name"] for s in candidate.interferents],
        },
    }


# --------------------------------------------------------------------------

def _self_test() -> int:
    print("normalise_job_spec")
    messy = {
        "target": {"name": "procalcitonin", "uniprot": "P01258", "type": "peptide_hormone"},
        "modality": "aptamer",
        "n_designs": "fifteen",
        "validation_assay": "lateral flow",
        "interferents": [{"name": "calcitonin"}, {"name": "katacalcin"},
                         {"name": "CRP"}, {"name": "albumin"}],
        "success_criteria": {"min_iptm_target": 0.65},
    }
    clean, repairs = normalise_job_spec(messy)
    for r in repairs:
        print("   repaired:", r)
    assert clean["target"]["type"] == "protein"
    assert clean["modality"] == "nanobody"
    assert clean["validation_assay"] == "sandwich ELISA"
    assert clean["n_designs"] == 15
    assert len(clean["interferents"]) == 3
    assert clean["success_criteria"]["min_iptm_target"] == 0.65
    assert clean["success_criteria"]["min_selectivity_margin"] == 0.2

    print("\nbuild_candidate + rank")
    raw = [
        ("D01", 0.88, [0.30, 0.41, 0.25]),   # strong and selective
        ("D02", 0.91, [0.86, 0.33, 0.29]),   # strong but binds an interferent
        ("D03", 0.52, [0.11, 0.09, 0.14]),   # selective but weak
        ("D04", 0.74, [0.62, 0.55, 0.40]),   # marginal
    ]
    names = ["serum albumin", "immunoglobulin G", "serum amyloid A"]
    cands = [
        build_candidate(
            did, "Q" * 120, "nanobody",
            {"iptm": t, "confidence": round(t - 0.05, 2)},
            [{"name": n, "iptm": v} for n, v in zip(names, ints)],
        )
        for did, t, ints in raw
    ]
    ordered = rank(cands)
    for c in ordered:
        print(f"   {c.design_id}  target={c.target_iptm}  margin={c.selectivity_margin:<7}"
              f" worst={c.worst_interferent:<17} {','.join(c.flags)}")

    assert ordered[0].design_id == "D01", "widest selectivity margin must win"
    assert [c.design_id for c in ordered] == sorted(
        [c.design_id for c in ordered],
        key=lambda d: next(-c.selectivity_margin for c in ordered if c.design_id == d),
    ), "ordering must follow selectivity margin"
    assert ordered[-1].design_id == "D02", "the least selective design must rank last"
    assert "interferent_above_threshold" in [f for c in ordered
                                             if c.design_id == "D02"
                                             for f in c.flags]

    print("\nselectivity_table")
    table = selectivity_table(ordered)
    assert table["interferents"] == names
    assert len(table["rows"]) == 4
    print("   interferents:", table["interferents"])
    print("   top row:", table["rows"][0])

    print("\nmodel2_input")
    payload = model2_input(clean, ordered[0])
    assert set(payload) == {"job_spec", "candidate"}
    print("   ", json.dumps(payload["candidate"]))

    print("\nall checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(_self_test())
