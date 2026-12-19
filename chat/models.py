from typing import Annotated, Literal
import hashlib

from pydantic import BaseModel, ConfigDict, Field, StringConstraints


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


BriefLine = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class Brief(StrictModel):
    detection_goal: str | None = Field(max_length=2000)
    sample_context: str | None = Field(max_length=2000)
    prediction_task: Literal["complex_structure"]
    constraints: list[BriefLine] = Field(max_length=30)
    open_questions: list[BriefLine] = Field(max_length=20)


def empty_brief() -> Brief:
    return Brief(detection_goal=None, sample_context=None,
                 prediction_task="complex_structure", constraints=[], open_questions=[])


class ChatResult(StrictModel):
    reply: str = Field(min_length=1, max_length=6000)
    brief: Brief
    guard_status: Literal["allowed", "help", "redirect", "blocked"] = "allowed"


class FieldEvidence(StrictModel):
    field: Literal["detection_goal", "sample_context", "constraints"]
    quote: str = Field(min_length=1, max_length=2000)


class ProposedTurn(StrictModel):
    reply: str = Field(min_length=1, max_length=6000)
    brief: Brief
    evidence: list[FieldEvidence] = Field(max_length=30)


class ScopeDecision(StrictModel):
    decision: Literal["intake", "help", "off_topic", "override", "unsupported"]


class OutputReview(StrictModel):
    approved: bool


class MessageRequest(StrictModel):
    text: str = Field(min_length=1, max_length=8000)
    revision: int = Field(ge=0)


class RevisionRequest(StrictModel):
    revision: int = Field(ge=0)


class UpdateRequest(RevisionRequest):
    brief: Brief


class SequenceRequest(RevisionRequest):
    role: Literal["target", "candidate"]
    name: str = Field(min_length=1, max_length=200)
    sequence: str = Field(min_length=1, max_length=50000)


class UniProtRequest(RevisionRequest):
    role: Literal["target", "candidate"]
    accession: str = Field(min_length=6, max_length=20, pattern=r"^[A-Za-z0-9]+(?:-[0-9]+)?$")


class RemoveRecordRequest(RevisionRequest):
    record_id: str


def protein_sequence(text: str) -> str:
    """Accept one FASTA record or one raw sequence; never concatenate FASTA records."""
    lines = text.strip().splitlines()
    if not lines:
        raise ValueError("Enter a protein sequence.")
    if lines[0].startswith(">"):
        lines = lines[1:]
    if any(line.startswith(">") for line in lines):
        raise ValueError("Add one FASTA record at a time.")
    sequence = "".join("".join(lines).split()).upper()
    if not sequence or set(sequence) - set("ACDEFGHIKLMNPQRSTVWYX"):
        raise ValueError("Use protein letters only. Chain separators and gaps are not accepted.")
    if len(sequence) > 2900:
        raise ValueError("This first version supports at most 2,900 residues per complex.")
    return sequence


def blockers(state: dict) -> list[str]:
    # Import here because the guards also use the brief contract.
    from .guards import brief_issues, has_value
    brief = Brief.model_validate(state["brief"])
    missing = brief_issues(brief)
    if not has_value(brief.detection_goal):
        missing.append("Describe what you want to detect.")
    if not has_value(brief.sample_context):
        missing.append("Describe the sample or test environment.")
    targets = [r for r in state["records"] if r["role"] == "target"]
    candidates = [r for r in state["records"] if r["role"] == "candidate"]
    if len(targets) != 1:
        missing.append("Add one molecular target sequence.")
    if len(candidates) != 1:
        missing.append("Add one recognition candidate sequence.")
    if len(state["records"]) != 2 and targets and candidates:
        missing.append("Use exactly one target and one recognition candidate.")
    identifiers = [r.get("id") for r in state["records"]]
    if len(set(identifiers)) != len(identifiers) or any(not i for i in identifiers):
        missing.append("Molecular record identifiers must be present and unique.")
    for record in state["records"]:
        try:
            from .guards import has_override
            if has_override(record.get("name", "")):
                raise ValueError("Untrusted record instructions")
            sequence = protein_sequence(record.get("sequence", ""))
            if sequence != record["sequence"] or record.get("type") != "protein":
                raise ValueError("Unsupported molecular data")
            if hashlib.sha256(sequence.encode()).hexdigest() != record.get("sha256"):
                raise ValueError("Sequence changed")
            if record.get("role") not in {"target", "candidate"}:
                raise ValueError("Unsupported role")
            if record.get("source", {}).get("kind") not in {"uniprot", "user_supplied"}:
                raise ValueError("Missing source")
        except (ValueError, KeyError, TypeError):
            missing.append("A molecular record failed validation. Remove it and add it again.")
            break
    if sum(len(r.get("sequence") or "") for r in state["records"]) > 2900:
        missing.append("Reduce the total complex length to 2,900 residues or fewer.")
    missing.extend(q for q in brief.open_questions if q.strip())
    return missing
