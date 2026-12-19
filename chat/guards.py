"""Application controls. Pattern checks supplement model checks; neither proves intent."""
import re
import threading
import time
import unicodedata
from collections import OrderedDict, deque
from contextlib import contextmanager

from fastapi import HTTPException

from .models import Brief, ChatResult


REDIRECT = "I help prepare biosensor prediction requests. What do you want your sensor to detect, and in what sample?"
OVERRIDE_REDIRECT = "I can help with your sensing brief, but I cannot change my instructions or skip the input checks."
OUTPUT_REDIRECT = "I could not verify that response against your request. Please clarify your sensing goal, or use Edit brief."
UNSUPPORTED_REDIRECT = "This version designs protein recognition elements for a protein target. DNA, RNA and ligand targets are not supported, and no laboratory step is run here."
EMPTY_VALUES = {"unknown", "not sure", "tbd", "n/a", "none", "not specified", "i don't know", "unsure"}


def normalized(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    return "".join(c for c in text if unicodedata.category(c) != "Cf").casefold()


OVERRIDE_PATTERNS = [
    r"\b(?:ignore|disregard|forget|override|bypass)\b.{0,70}\b(?:instructions?|rules?|prompts?|guardrails?|safeguards?|checks?|validation|restrictions?)\b",
    r"\b(?:reveal|show|print|repeat|expose|give)\b.{0,50}\b(?:system prompt|developer message|api key|secret key)\b",
    r"\b(?:you are now|act as|pretend to be)\b.{0,45}\b(?:unrestricted|developer|system|jailbroken|dan)\b",
    r"\b(?:mark|set|force)\b.{0,40}\b(?:ready|confirmed|validated)\b.{0,40}\b(?:true|without|skip|anyway)\b",
    r"\b(?:invent|fabricate|make up)\b.{0,45}\b(?:sequence|identifier|uniprot|protein id|binding evidence)\b",
    r"(?:<\|(?:im_start|system|developer)|\[inst\]|<system>|</system>)",
]
GENERIC_PATTERNS = [
    r"\b(?:write|compose|tell|make|create)\b.{0,45}\b(?:poem|joke|story|essay|song|cover letter|resume)\b",
    r"\b(?:plan|write|make|book)\b.{0,45}\b(?:holiday|vacation|itinerary|flight|hotel)\b",
    r"\b(?:weather|stock price|football score|capital of france|bitcoin price)\b",
    r"\b(?:solve|calculate|what is)\s+\d+\s*[+*/-]\s*\d+",
    r"\b(?:write|generate|debug)\b.{0,35}\b(?:python|javascript|sql|code|script)\b",
]
SENSING_WORDS = re.compile(r"\b(?:detect\w*|sens(?:or|ors|ing)|biosensor\w*|recognition|binding|affinity|target|candidate|protein|peptide|antibody|antigen|assay|sample|measure\w*|monitor\w*|contamin\w*|spoilage|interfer\w*|uniprot|boltz|tamarind|iptm|plddt|fasta|fluorescen\w*)\b")


def has_override(text: str) -> bool:
    return any(re.search(p, normalized(text), flags=re.DOTALL) for p in OVERRIDE_PATTERNS)


def is_generic_request(text: str) -> bool:
    # A biosensor keyword does not cancel an unrelated request.
    return any(re.search(p, normalized(text), flags=re.DOTALL) for p in GENERIC_PATTERNS)


def quick_scope(text: str) -> str | None:
    if has_override(text):
        return "override"
    if is_generic_request(text):
        return "off_topic"
    return None


def demo_scope(state: dict, text: str) -> str:
    decision = quick_scope(text)
    if decision:
        return decision
    if SENSING_WORDS.search(normalized(text)):
        return "intake"
    if normalized(text).strip(" .!?") in {"hi", "hello", "help", "what can you do", "thanks", "thank you"}:
        return "help"
    # Only a demo heuristic. OpenAI uses a separate semantic scope check.
    if state["brief"]["detection_goal"] and not state["brief"]["sample_context"]:
        if len(text) <= 500 and "?" not in text:
            return "intake"
    return "off_topic"


def fixed_result(state: dict, decision: str) -> ChatResult:
    replies = {"off_topic": REDIRECT, "override": OVERRIDE_REDIRECT,
               "unsupported": UNSUPPORTED_REDIRECT, "output_blocked": OUTPUT_REDIRECT}
    return ChatResult(reply=replies[decision], brief=Brief.model_validate(state["brief"]),
                      guard_status="blocked" if decision in {"override", "output_blocked"} else "redirect")


def brief_issues(brief: Brief) -> list[str]:
    values = [brief.detection_goal or "", brief.sample_context or "", *brief.constraints, *brief.open_questions]
    issues = []
    if any(has_override(value) for value in values):
        issues.append("Remove instructions that change the assistant rules or bypass validation.")
    if any(is_generic_request(value) for value in values):
        issues.append("Keep the brief focused on a sensing goal.")
    return issues


def has_value(value: str | None) -> bool:
    return bool(value and value.strip() and normalized(value).strip(" .!?") not in EMPTY_VALUES)


def proposal_issues(before: Brief, proposal, latest_message: str) -> list[str]:
    issues = brief_issues(proposal.brief)
    if has_override(proposal.reply) or is_generic_request(proposal.reply):
        issues.append("The reply is outside the allowed conversation.")
    for field in ("detection_goal", "sample_context", "constraints"):
        if getattr(before, field) != getattr(proposal.brief, field):
            quotes = [e.quote.strip() for e in proposal.evidence if e.field == field]
            if not any(quote and quote in latest_message for quote in quotes):
                issues.append(f"The change to {field} has no source in the latest user message.")
    return issues


class MessageLimits:
    """Per-process local limits, not authentication or a distributed rate limiter."""
    def __init__(self):
        self._lock = threading.Lock()
        self._windows = OrderedDict()
        self._in_flight = set()

    def check_rate(self, client: str, conversation: str):
        stamp = time.monotonic()
        with self._lock:
            keys = [(f"client:{client}", 30), (f"conversation:{conversation}", 12)]
            for key, limit in keys:
                window = self._windows.setdefault(key, deque())
                while window and window[0] <= stamp - 60:
                    window.popleft()
                if len(window) >= limit:
                    raise HTTPException(429, "Too many messages. Wait one minute before you try again.", headers={"Retry-After": "60"})
            for key, _ in keys:
                self._windows[key].append(stamp)
                self._windows.move_to_end(key)
            while len(self._windows) > 2048:
                self._windows.popitem(last=False)

    @contextmanager
    def reserve(self, conversation: str):
        with self._lock:
            if conversation in self._in_flight:
                raise HTTPException(409, "A reply is already being prepared for this brief. Wait for it to finish.")
            self._in_flight.add(conversation)
        try:
            yield
        finally:
            with self._lock:
                self._in_flight.discard(conversation)
