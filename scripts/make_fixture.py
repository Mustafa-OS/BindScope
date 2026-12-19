"""Create placeholder design fixtures so the pipeline runs end to end before real
Tamarind results exist.

Every fixture carries source="placeholder". The front end must show that label, and
the real fixtures written from Tamarind output will carry source="tamarind" instead.
Nothing here is a prediction, and nothing here may be presented as one.

    python scripts/make_fixture.py crp
    python scripts/make_fixture.py --all
"""

import argparse
import json
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIX = ROOT / "data" / "fixtures"
FIX.mkdir(parents=True, exist_ok=True)

# Nanobody framework with the three CDR positions marked, so placeholder sequences
# at least have the right shape and length for a VHH.
FRAMEWORK = (
    "QVQLVESGGGLVQPGGSLRLSCAAS{cdr1}WVRQAPGKGLEWVS{cdr2}"
    "RFTISRDNSKNTLYLQMNSLRAEDTAVYYC{cdr3}WGQGTLVTVSS"
)
AA = "ACDEFGHIKLMNPQRSTVWY"

CASES = {
    "c-reactive-protein": {
        "uniprot": "P02741",
        "aliases": ["CRP", "C reactive protein", "human C-reactive protein"],
        "interferents": ["serum albumin", "immunoglobulin G", "serum amyloid A"],
    },
    "cardiac-troponin-i": {
        "uniprot": "P19429",
        "aliases": ["troponin I", "cTnI", "TNNI3"],
        "interferents": ["skeletal troponin I", "myoglobin", "serum albumin"],
    },
    "interleukin-6": {
        "uniprot": "P05231",
        "aliases": ["IL-6", "IL6"],
        "interferents": ["interleukin-8", "soluble interleukin-6 receptor",
                         "serum albumin"],
    },
    "procalcitonin": {
        "uniprot": "P01258",
        "aliases": ["PCT", "CALCA"],
        "interferents": ["calcitonin", "katacalcin", "C-reactive protein"],
    },
}
ALIASES = {"crp": "c-reactive-protein", "tnni3": "cardiac-troponin-i",
           "il6": "interleukin-6", "pct": "procalcitonin"}


def sequence(rng):
    return FRAMEWORK.format(
        cdr1="".join(rng.choice(AA) for _ in range(rng.randint(5, 10))),
        cdr2="".join(rng.choice(AA) for _ in range(rng.randint(8, 12))),
        cdr3="".join(rng.choice(AA) for _ in range(rng.randint(10, 18))),
    )


def make(slug: str, n: int = 15, seed: int = 0) -> Path:
    case = CASES[slug]
    interferents = case["interferents"]
    rng = random.Random(f"{slug}-{seed}")
    designs = []
    for i in range(1, n + 1):
        # A realistic spread: a few good, several middling, some that bind nothing,
        # and one that binds an interferent harder than the target.
        target = round(min(0.95, max(0.18, rng.betavariate(2.2, 2.0))), 3)
        scores = []
        for name in interferents:
            if i == 3:  # the cautionary one
                v = round(min(0.93, target + rng.uniform(0.02, 0.10)), 3)
            else:
                v = round(max(0.05, target * rng.uniform(0.18, 0.75)), 3)
            scores.append({"name": name, "iptm": v})
        designs.append({
            "design_id": f"D{i:02d}",
            "sequence": sequence(rng),
            "target_scores": {"iptm": target,
                              "confidence": round(max(0.1, target - 0.05), 3)},
            "interferent_scores": scores,
        })

    payload = {
        "slug": slug,
        "uniprot": case["uniprot"],
        "aliases": case["aliases"],
        "source": "placeholder",
        "warning": "SIMULATED NUMBERS. Not Boltz output. Replace with real Tamarind "
                   "results before showing this to anyone as a prediction.",
        "interferents": interferents,
        "designs": designs,
    }
    path = FIX / f"{slug}.json"
    path.write_text(json.dumps(payload, indent=2))
    return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("slug", nargs="?")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("-n", type=int, default=15)
    args = ap.parse_args()

    slugs = list(CASES) if args.all else [ALIASES.get(args.slug, args.slug)]
    for s in slugs:
        if s not in CASES:
            raise SystemExit(f"unknown target {s!r}; known: {list(CASES)}")
        print(" wrote", make(s, args.n))


if __name__ == "__main__":
    main()


def make_for_spec(spec: dict, n: int = 15):
    """A placeholder design set for a target that has not been run on Tamarind.

    Marked source="placeholder" like every other simulated fixture, so the
    interface and the README can say plainly that these numbers are not
    predictions. It exists so the pipeline can be demonstrated on any molecule
    the user asks for, not only the four we pre-computed.
    """
    import json as _json
    target = spec.get("target") or {}
    name = target.get("name") or "target"
    slug = "".join(c if c.isalnum() else "-" for c in name.lower()).strip("-")[:48]
    interferents = [i.get("name") for i in (spec.get("interferents") or [])
                    if i.get("name")][:3]
    while len(interferents) < 3:
        interferents.append(f"interferent {len(interferents) + 1}")

    rng = random.Random(slug)
    designs = []
    for i in range(1, n + 1):
        t = round(min(0.95, max(0.15, rng.betavariate(2.2, 2.2))), 3)
        scores = []
        for label in interferents:
            v = (round(min(0.93, t + rng.uniform(0.02, 0.10)), 3) if i == 3
                 else round(max(0.05, t * rng.uniform(0.18, 0.75)), 3))
            scores.append({"name": label, "iptm": v})
        designs.append({
            "design_id": f"D{i:02d}",
            "sequence": sequence(rng),
            "target_scores": {"iptm": t, "confidence": round(max(0.1, t - 0.05), 3)},
            "interferent_scores": scores,
        })

    payload = {
        "slug": slug,
        "uniprot": target.get("uniprot"),
        "source": "placeholder",
        "warning": "SIMULATED NUMBERS. Not Boltz output. Generated because no "
                   "Tamarind run exists for this target yet.",
        "interferents": interferents,
        "designs": designs,
    }
    path = FIX / f"{slug}.json"
    path.write_text(_json.dumps(payload, indent=2))
    return path
