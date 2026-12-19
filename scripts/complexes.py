"""Serve each design's own predicted complex, instead of the target structure.

Every Boltz-2 scoring job returns `best.pdb` - the binder docked against its
partner - and those zips are already on disk under data/runs. The interface was
falling back to the target's PDB entry for every candidate, so five different
designs rendered the same picture.

The zip we want is the one scored against the TARGET, not an interferent:

    {target-slug}-{design_id}-{target-slug}.zip

Extracted once into data/structures/ and served from there.
"""

from __future__ import annotations

import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUNS = ROOT / "data" / "runs"
OUT = ROOT / "data" / "structures"
OUT.mkdir(parents=True, exist_ok=True)

# In order of preference. best.pdb is Boltz-2's chosen model; the AlphaFold
# archives carry their own ranked prediction under a longer name.
CANDIDATES = ("best.pdb", "predictions/result/result_model_0.pdb")


def slug(text: str) -> str:
    return "".join(c if c.isalnum() else "-" for c in (text or "").lower()).strip("-")


def _zip_for(target_slug: str, design_id: str) -> Path | None:
    """The scoring archive for this design against its own target."""
    exact = RUNS / f"{target_slug}-{design_id}-{target_slug}.zip"
    if exact.exists():
        return exact
    # Job names are truncated to 60 characters, so a long target name loses its
    # tail and the exact match above misses.
    prefix = f"{target_slug}-{design_id}-"
    matches = sorted(p for p in RUNS.glob(f"{prefix}*.zip")
                     if not p.stem.endswith("-af"))
    for path in matches:
        partner = path.stem[len(prefix):]
        if target_slug.startswith(partner) or partner.startswith(target_slug[:20]):
            return path
    return matches[0] if matches else None


def extract(target_name: str, design_id: str) -> Path | None:
    """The predicted complex for one design, cached on disk. None if absent."""
    target_slug = slug(target_name)
    if not target_slug or not re.fullmatch(r"[A-Za-z0-9_-]{1,20}", design_id or ""):
        return None

    out = OUT / f"{target_slug}-{design_id}.pdb"
    if out.exists() and out.stat().st_size > 0:
        return out

    archive = _zip_for(target_slug, design_id)
    if not archive:
        return None
    try:
        with zipfile.ZipFile(archive) as z:
            names = set(z.namelist())
            for wanted in CANDIDATES:
                if wanted in names:
                    out.write_bytes(z.read(wanted))
                    return out
            # Fall back to any .pdb that is not an input copy.
            for name in sorted(names):
                if name.endswith(".pdb") and "input" not in name.lower():
                    out.write_bytes(z.read(name))
                    return out
    except Exception:  # noqa: BLE001
        return None
    return None


def available(target_name: str, design_id: str) -> bool:
    return extract(target_name, design_id) is not None


if __name__ == "__main__":
    import json
    import sys

    runs_file = ROOT / "data" / "generated" / "seeded_runs.json"
    seeded = json.loads(runs_file.read_text()) if runs_file.exists() else {}
    total = found = 0
    for slug_name, run_id in sorted(seeded.items()):
        path = ROOT / "data" / "runs" / f"{run_id}.json"
        if not path.exists():
            continue
        run = json.loads(path.read_text())
        name = ((run.get("job_spec") or {}).get("target") or {}).get("name", slug_name)
        print(f"\n  {name}")
        for c in run.get("candidates") or []:
            total += 1
            p = extract(name, c["design_id"])
            if p:
                found += 1
                print(f"    {c['design_id']}  {p.name}  {p.stat().st_size // 1024} KB")
            else:
                print(f"    {c['design_id']}  no complex on disk")
    print(f"\n  {found} of {total} candidates have a predicted complex")
    sys.exit(0)
