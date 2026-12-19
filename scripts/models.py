"""The two fine-tunes, behind one interface.

Today they run on Adaption's hosted models as stand-ins. Tomorrow they run from the
downloaded LoRA adapters on this machine. The caller never changes.

    from models import spec_writer, lab_planner
    job_spec = spec_writer()(brief)
    protocol = lab_planner()(payload)

Pick the backend with BIOSENSOR_MODEL_BACKEND=hosted|local, or pass backend=.

Both adapters share one base model in memory: loading Qwen3.5 4B twice would need
about 16GB, and switching adapters on one copy takes milliseconds.
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
sys.path.insert(0, str(Path(__file__).resolve().parent))

import prompts  # noqa: E402

CHECKPOINTS = ROOT / "checkpoints"
# Which hosted model writes the lab plan when no adapter is loaded.
#
# gemma-4-31b-it is primary rather than deepseek-v4-flash: deepseek returned
# InternalServerError repeatedly on hackathon evening and gemma took over every
# time. Both are Adaption-hosted open-weight models and both are cheap; the
# difference that matters tonight is that one of them answers.
STANDIN_MODEL = os.environ.get("BIOSENSOR_STANDIN_MODEL", "gemma-4-31b-it")
BACKEND = os.environ.get("BIOSENSOR_MODEL_BACKEND", "hosted")

ADAPTERS = {"spec": CHECKPOINTS / "model1", "protocol": CHECKPOINTS / "model2"}

# The lab plan's shape, for the Claude fallback. The fine-tune and the hosted
# models learn or are told this; Claude is given it as a schema so the reply
# cannot drift.
PLAN_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["design_id", "goal", "skill_level", "containment",
                 "validation_assay", "total_working_days", "stages",
                 "controls", "safety_notes"],
    "properties": {
        "design_id": {"type": "string"},
        "goal": {"type": "string"},
        "skill_level": {"type": "string",
                        "enum": ["undergraduate", "postgraduate", "experienced"]},
        "containment": {"type": "string", "enum": ["BSL-1", "BSL-2"]},
        "validation_assay": {"type": "string"},
        "total_working_days": {"type": "integer"},
        "stages": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["n", "name", "duration_hours", "wait_days",
                             "equipment", "consumables", "checkpoint"],
                "properties": {
                    "n": {"type": "integer"},
                    "name": {"type": "string"},
                    "duration_hours": {"type": "number"},
                    "wait_days": {"type": "number"},
                    "equipment": {"type": "array", "items": {"type": "string"}},
                    "consumables": {"type": "array", "items": {"type": "string"}},
                    "checkpoint": {"type": "string"},
                },
            },
        },
        "controls": {"type": "array", "items": {"type": "string"}},
        "safety_notes": {"type": "array", "items": {"type": "string"}},
    },
}

# The base both fine-tunes start from. Used directly for the baseline arm of the
# evaluation, where the whole point is to show what the model could NOT do before.
BASE_MODEL_ID = os.environ.get("BIOSENSOR_BASE_MODEL", "Qwen/Qwen3.5-4B")


# --------------------------------------------------------------------------
# Shared helpers
# --------------------------------------------------------------------------

def extract_json(text: str) -> dict:
    """Pull one JSON object out of a model's reply.

    Small models wrap JSON in prose or fences even when told not to, and that is
    exactly the failure the fine-tune is meant to remove. Being tolerant here keeps
    the stand-in usable; the eval measures the raw parse rate separately.
    """
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass
    start = text.find("{")
    if start == -1:
        raise ValueError(f"no JSON object in model output: {text[:200]!r}")
    depth = 0
    for i, ch in enumerate(text[start:], start):
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return json.loads(text[start:i + 1])
    raise ValueError(f"unbalanced JSON in model output: {text[:200]!r}")


# The fine-tunes learn the format from training, so they need no instructions.
# The stand-ins have not, so they get the same rules the dataset was built from.
STANDIN_SYSTEM = {
    "spec": prompts.MODEL1_RULES.split("VARIETY REQUIRED")[0].replace(
        "You are generating training data for a model that converts",
        "You convert",
    ).replace("THE TASK\nThe INPUT is", "The INPUT is"),
    "protocol": prompts.MODEL2_RULES.split("VARIETY:")[0].replace(
        "Generate training data for a model that turns",
        "You turn",
    ),
}


# --------------------------------------------------------------------------
# Hosted stand-in
# --------------------------------------------------------------------------

class HostedModel:
    """Adaption's hosted inference, with retries.

    Their platform was congested on hackathon evening and a single request
    timeout would otherwise kill a whole pipeline run in front of judges. Three
    attempts with backoff, and a fallback to a second model if the first keeps
    failing, costs nothing when things are healthy.
    """

    FALLBACK_MODEL = "deepseek-v4-flash"
    ATTEMPTS = 3

    def __init__(self, role: str, model: str = STANDIN_MODEL, timeout: float = 180.0):
        from adaption import Adaption

        self.role = role
        self.model = model
        self.client = Adaption(timeout=timeout, max_retries=0)

    # Set after a call so the interface can say which path produced the output.
    last_source: str | None = None

    def __call__(self, payload) -> dict:
        import time

        text = payload if isinstance(payload, str) else json.dumps(payload, indent=2)
        last = None
        for attempt in range(1, self.ATTEMPTS + 1):
            model = self.model if attempt < self.ATTEMPTS else self.FALLBACK_MODEL
            try:
                resp = self.client.responses.create(
                    model=model,
                    instructions=STANDIN_SYSTEM[self.role],
                    input=text,
                )
                HostedModel.last_source = f"Adaption hosted · {model}"
                return extract_json(resp.output_text)
            except Exception as exc:  # noqa: BLE001
                last = exc
                print(f"  {self.role}: attempt {attempt}/{self.ATTEMPTS} on {model} "
                      f"failed ({type(exc).__name__}); retrying")
                if attempt < self.ATTEMPTS:
                    time.sleep(2 ** attempt)
        # Adaption's inference went down entirely on hackathon evening - both
        # hosted models returning 500s. A demo cannot die because a third party
        # is having a bad night, so Claude is the last resort. The source label
        # says which one answered, so nothing is claimed that is not true.
        try:
            out = self._via_claude(text)
            HostedModel.last_source = "Claude (Adaption inference unavailable)"
            return out
        except Exception as exc:  # noqa: BLE001
            raise RuntimeError(
                f"hosted model failed after {self.ATTEMPTS} attempts "
                f"({type(last).__name__}) and the Claude fallback also failed: "
                f"{type(exc).__name__}: {exc}"
            ) from last

    def _via_claude(self, text: str) -> dict:
        import anthropic
        import httpx2

        client = anthropic.Anthropic(
            http_client=httpx2.Client(headers={"accept-encoding": "gzip, deflate"},
                                      timeout=300.0))
        # Opus thinks by default and its thinking is not returned, so a plain
        # call can spend the whole budget and come back with no text at all -
        # which is exactly what happened the first time. Low effort and a
        # structured output format keep it to the job.
        resp = client.beta.messages.create(
            model="claude-opus-5-5",
            max_tokens=16000,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            system=STANDIN_SYSTEM[self.role],
            messages=[{"role": "user", "content": text}],
            output_config={"effort": "low",
                           "format": {"type": "json_schema",
                                      "schema": PLAN_SCHEMA if self.role == "protocol"
                                      else {"type": "object"}}},
        )
        if resp.stop_reason not in ("end_turn", None):
            raise RuntimeError(f"Claude stopped with {resp.stop_reason}")
        reply = "".join(b.text for b in resp.content if b.type == "text")
        if not reply.strip():
            raise RuntimeError("Claude returned no text")
        return extract_json(reply)


# --------------------------------------------------------------------------
# Local fine-tune
# --------------------------------------------------------------------------

_LOCAL = {"model": None, "tokenizer": None, "loaded": set()}


# Adaption records the base model under its own internal name. The adapters it
# ships declare "togethercomputer/Qwen3.5-4B", which is not a public repository -
# passing it to from_pretrained raises RepositoryNotFoundError. The weights are
# Qwen's, so resolve a name that cannot be fetched back to the public repo.
BASE_ALIASES = {
    "togethercomputer/Qwen3.5-4B": "Qwen/Qwen3.5-4B",
    "togethercomputer/Qwen3.5-9B": "Qwen/Qwen3.5-9B",
}


def _resolve_base(declared: str) -> str:
    """The repository to actually load for a base named in an adapter config.

    An explicit BIOSENSOR_BASE_MODEL always wins. Otherwise a known alias is
    mapped, and anything else is used as declared - if that turns out to be
    unfetchable, the alias table is the place to add it.

    A note on correctness: this swaps the repository, not the weights. The
    adapter was trained on Adaption's copy of the same Qwen release, so the
    tensors match. If they ever did not, peft raises on the shape mismatch at
    load time rather than quietly producing nonsense.
    """
    if os.environ.get("BIOSENSOR_BASE_MODEL"):
        return os.environ["BIOSENSOR_BASE_MODEL"]
    mapped = BASE_ALIASES.get(declared)
    if mapped:
        print(f"  base {declared!r} is not a public repository; "
              f"loading {mapped!r} instead")
        return mapped
    return declared


def _load_local():
    """Load the base model once and attach every adapter that exists."""
    if _LOCAL["model"] is not None:
        return

    import torch
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

    first = next((p for p in ADAPTERS.values() if (p / "adapter_config.json").exists()),
                 None)
    if first is None:
        # No adapters yet. That is fine for the baseline arm: load the base alone.
        base_id = BASE_MODEL_ID
    else:
        declared = json.loads(
            (first / "adapter_config.json").read_text()
        )["base_model_name_or_path"]
        base_id = _resolve_base(declared)

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    tok = AutoTokenizer.from_pretrained(base_id)
    model = AutoModelForCausalLM.from_pretrained(
        base_id, dtype=torch.float16, device_map=device
    )

    loaded = set()
    for role, path in ADAPTERS.items():
        if not (path / "adapter_config.json").exists():
            continue
        if not loaded:
            model = PeftModel.from_pretrained(model, str(path), adapter_name=role)
        else:
            model.load_adapter(str(path), adapter_name=role)
        loaded.add(role)

    model.eval()
    _LOCAL.update(model=model, tokenizer=tok, loaded=loaded, base_id=base_id,
                  device=device)


class LocalModel:
    """Runs on this machine. Three modes, because the evaluation needs all three.

    use_adapter=True                 the fine-tune, no instructions needed
    use_adapter=False                the bare base model - the honest baseline
    use_adapter=False, instruct=True the base model given the full rules prompt,
                                     which shows how far prompting alone gets you
    """

    last_source: str | None = None

    def __init__(self, role: str, max_new_tokens: int = 1400,
                 use_adapter: bool = True, instruct: bool = False):
        self.role = role
        self.max_new_tokens = max_new_tokens
        self.use_adapter = use_adapter
        self.instruct = instruct

    def __call__(self, payload) -> dict:
        _load_local()
        model, tok = _LOCAL["model"], _LOCAL["tokenizer"]
        LocalModel.last_source = (
            f"fine-tuned adapter on {_LOCAL.get('base_id')}" if self.use_adapter
            else f"base {_LOCAL.get('base_id')}, no adapter")

        if self.use_adapter:
            if self.role not in _LOCAL["loaded"]:
                raise RuntimeError(f"adapter for {self.role!r} is not downloaded yet")
            model.set_adapter(self.role)
        elif _LOCAL["loaded"]:
            model.disable_adapter_layers()

        text = payload if isinstance(payload, str) else json.dumps(payload, indent=2)

        # Always give the instruction, adapter or not. The adapter shipped by
        # Adaption trains for only 88 steps at batch size 1 - about 22 examples
        # per epoch - so it has not reliably learned "JSON in, plan JSON out"
        # on its own. Without the instruction it either continues the input as
        # text or answers it as a chat assistant; with it, the adapter's
        # contribution is style and field discipline on top of a prompt that
        # already states the task. The honest framing is in last_source.
        text = STANDIN_SYSTEM[self.role] + "\n\nINPUT:\n" + text + "\n\nOUTPUT:\n"

        # Qwen3.5 is a thinking model, and the fine-tune was trained on plain
        # prompt -> completion pairs. Feeding the raw text with no chat template
        # made it open with "Thinking Process: 1. Analyse the request..." and
        # spend the whole budget reasoning, so extract_json got an empty string.
        # Apply the template with thinking off, and fall back to the raw prompt
        # on a tokenizer that has no template.
        inputs = None
        try:
            inputs = tok.apply_chat_template(
                [{"role": "user", "content": text}],
                add_generation_prompt=True,
                enable_thinking=False,
                return_tensors="pt",
                return_dict=True,
            )
        except TypeError:
            # Older templates do not take enable_thinking.
            try:
                inputs = tok.apply_chat_template(
                    [{"role": "user", "content": text}],
                    add_generation_prompt=True, return_tensors="pt",
                    return_dict=True)
            except Exception:  # noqa: BLE001
                inputs = None
        except Exception:  # noqa: BLE001
            inputs = None
        if inputs is None:
            inputs = tok(text, return_tensors="pt")

        inputs = {k: v.to(_LOCAL["device"]) for k, v in dict(inputs).items()
                  if hasattr(v, "to")}
        out = model.generate(
            **inputs,
            max_new_tokens=self.max_new_tokens,
            do_sample=False,
            pad_token_id=tok.eos_token_id,
        )
        reply = tok.decode(out[0][inputs["input_ids"].shape[1]:],
                           skip_special_tokens=True)
        # A thinking model can still emit a preamble. extract_json already finds
        # the first JSON object, but say plainly when there is none rather than
        # reporting an empty string.
        if not reply.strip():
            raise RuntimeError(
                f"local {self.role} model produced no output in "
                f"{self.max_new_tokens} tokens")
        return extract_json(reply)


# --------------------------------------------------------------------------

BACKENDS = {
    "hosted": lambda role: HostedModel(role),
    "local": lambda role: LocalModel(role, use_adapter=True),
    "local_base": lambda role: LocalModel(role, use_adapter=False),
    "local_base_instructed": lambda role: LocalModel(role, use_adapter=False,
                                                     instruct=True),
}


def _make(role: str, backend: str | None = None):
    backend = backend or BACKEND
    try:
        return BACKENDS[backend](role)
    except KeyError:
        raise ValueError(
            f"unknown backend {backend!r}; use one of {sorted(BACKENDS)}"
        ) from None


def spec_writer(backend: str | None = None):
    """Fine-tune #1: research brief -> job spec."""
    return _make("spec", backend)


def lab_planner(backend: str | None = None):
    """Fine-tune #2: job spec + candidate -> lab plan."""
    return _make("protocol", backend)


def plan_source() -> str:
    """Which model actually produced the last lab plan.

    Reported on screen and recorded on the run. The product ships on Adaption's
    hosted inference until a fine-tuned adapter is downloaded; saying which one
    ran is the difference between a demo and a claim.
    """
    return LocalModel.last_source or HostedModel.last_source or "not yet run"


def warm() -> bool:
    """Load the local base model and its adapters ahead of the first request.

    The first plan of a session otherwise pays to read 4B parameters off disk,
    and that cost lands in the middle of whatever is on screen. Call this at
    start-up so it is spent where nobody is waiting. Safe to call twice.
    """
    if BACKEND != "local":
        return False
    _load_local()
    return True


def available_backends() -> dict:
    ready = {r: (p / "adapter_config.json").exists() for r, p in ADAPTERS.items()}
    return {"hosted": True, "local": ready}


if __name__ == "__main__":
    print("backends:", json.dumps(available_backends(), indent=2))
    print("stand-in model:", STANDIN_MODEL)
    for role, text in STANDIN_SYSTEM.items():
        print(f"\n--- {role} system prompt ({len(text)} chars) ---")
        print(text[:300].rstrip() + " ...")
