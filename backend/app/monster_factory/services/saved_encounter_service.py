"""Service layer for resolving a saved_encounter_monster entry (Combat Planner rework Task 1.3).

Converts ORM objects to the pure resolve_monster() calculator's input shapes.
This is the only place in this pipeline that touches the database.
"""
from __future__ import annotations

from sqlalchemy.orm import Session as DBSession

from ...models import SavedEncounterMonster
from ..calculators.resolve_monster import (
    LibraryMonsterInput,
    MonsterOverrideInput,
    ResolvedMonster,
    resolve_monster,
)
from .character_combat_service import resolve_monster_primary_turn


def resolve_saved_encounter_monster(entry: SavedEncounterMonster, db: DBSession) -> ResolvedMonster:
    """Resolve one saved_encounter_monster entry through the library/tag/override layers."""
    monster = entry.monster_stat_block
    primary_turn = resolve_monster_primary_turn(monster.id, db)

    library = LibraryMonsterInput(
        name=monster.name,
        hp_each=monster.hp,
        ac=monster.ac,
        attack_bonus=monster.attack_bonus,
        damage_per_round=primary_turn.total,
    )
    override = MonsterOverrideInput(
        hp_each=entry.hp_each,
        ac_override=entry.ac_override,
        attack_bonus_override=entry.attack_bonus_override,
        name_override=entry.name_override,
        damage_override=entry.damage_override,
    )
    return resolve_monster(library, override)
