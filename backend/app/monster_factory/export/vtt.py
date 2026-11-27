"""VTT export payload (Combat Planner rework Task 5.3).

Schema and image-hashing helpers for exporting a planned combat's monsters
for import into a VTT. File-first: GET /encounters/{id}/export/vtt returns
this exact shape, so a future first-class API can serve it unchanged.

No database access here -- see planned_combat_service.build_vtt_export for
the part that reads a SavedEncounter. Image fetching below is network I/O
(to hash/bundle an externally-hosted image), not DB access.
"""
from __future__ import annotations

import hashlib
from typing import Literal

import httpx
from pydantic import BaseModel

SCHEMA_VERSION = "dmtoolkit.planned_combat.v1"


class VttImageRef(BaseModel):
    filename: str
    sha256: str
    source_url: str


class VttMonster(BaseModel):
    entry_id: str
    external_id: str
    name: str
    count: int
    hp_each: int
    ac: int
    attack_bonus: int
    damage_per_round: float
    speed: int
    tags: list[str]
    notes: str | None
    image: VttImageRef | None = None


class VttBudgetSummary(BaseModel):
    expected_rounds: float
    hp_budget: float
    damage_budget_per_round: float


class VttCombat(BaseModel):
    id: str
    name: str
    # Private DM planning notes -- None unless the caller opts in
    # (include_notes=True). Unlike MonsterStatBlock.notes on each monster
    # below, which is flavor text meant for the token and always included.
    notes: str | None
    difficulty_preset_name: str | None
    budget: VttBudgetSummary


class VttExportPayload(BaseModel):
    schema_version: Literal["dmtoolkit.planned_combat.v1"] = SCHEMA_VERSION
    combat: VttCombat
    monsters: list[VttMonster]


def hash_image_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def image_filename(external_id: str, image_url: str) -> str:
    """Stable per-monster filename -- the same one used in the JSON's
    image.filename and inside the zip's images/ folder."""
    last_segment = image_url.rsplit("/", 1)[-1]
    ext = last_segment.rsplit(".", 1)[-1].lower() if "." in last_segment else "bin"
    return f"{external_id}.{ext}"


def fetch_image_bytes(image_url: str) -> bytes | None:
    """Best-effort fetch for hashing/bundling. None (not an error) if the
    image can't be reached -- the export still succeeds without it."""
    try:
        resp = httpx.get(image_url, timeout=10.0)
        resp.raise_for_status()
        return resp.content
    except httpx.HTTPError:
        return None
