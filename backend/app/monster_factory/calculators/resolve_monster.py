"""Pure three-layer monster resolution (Combat Planner rework Task 1.3).

No database access. The service layer loads a monster's library values (its
own stats plus its resolved primary turn total) and a saved_encounter_monster
entry's per-combat overrides, converts them to the input shapes below, and
calls resolve_monster().
"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

Provenance = Literal["library", "tag", "override"]


class ResolvedField(BaseModel):
    """One resolved value plus which layer it came from."""

    value: int | float | str
    provenance: Provenance


class LibraryMonsterInput(BaseModel):
    """Layer 1: the monster's own stat block and resolved primary turn total."""

    name: str
    hp_each: int
    ac: int
    attack_bonus: int
    damage_per_round: float


class MonsterOverrideInput(BaseModel):
    """Layer 3: per-combat overrides from the saved_encounter_monster entry."""

    hp_each: int | None = None
    ac_override: int | None = None
    attack_bonus_override: int | None = None
    name_override: str | None = None
    damage_override: float | None = None


class ResolvedMonster(BaseModel):
    """The fully resolved monster for one combat entry, with per-field provenance."""

    name: ResolvedField
    hp_each: ResolvedField
    ac: ResolvedField
    attack_bonus: ResolvedField
    damage_per_round: ResolvedField


def _resolve(library_value: int | float | str, override_value) -> ResolvedField:
    # Layer 2 (tag effects) is an intentional no-op in this rework: there is no
    # tag data source yet, so every field falls straight through library -> override.
    if override_value is not None:
        return ResolvedField(value=override_value, provenance="override")
    return ResolvedField(value=library_value, provenance="library")


def resolve_monster(library: LibraryMonsterInput, override: MonsterOverrideInput) -> ResolvedMonster:
    """Resolve one combat entry's monster through the library -> tag -> override layers."""
    return ResolvedMonster(
        name=_resolve(library.name, override.name_override),
        hp_each=_resolve(library.hp_each, override.hp_each),
        ac=_resolve(library.ac, override.ac_override),
        attack_bonus=_resolve(library.attack_bonus, override.attack_bonus_override),
        damage_per_round=_resolve(library.damage_per_round, override.damage_override),
    )
