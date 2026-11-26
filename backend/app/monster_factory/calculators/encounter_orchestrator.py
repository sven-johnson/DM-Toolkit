"""
Encounter Orchestrator — Task 2.5

Defines GeneratedMonster (the shape the D&D Beyond export still formats) and
loader helpers shared with the Planned Combat service. The encounter-generation
pipeline these loaders originally supported (GenerateEncounterInput /
GeneratedEncounter / generate_encounter()) was retired in the Combat Planner
rework (Task 5.1) in favor of the quickstart suggestion engine and the Planned
Combat builder.
"""
from __future__ import annotations

from pydantic import BaseModel
from sqlalchemy.orm import Session as DBSession, selectinload

from ...models import AbilityFlavor, GMProfile
from .ability_assignment import AbilityFlavorInput, MonsterAbilitySet
from .monster_stats import CalculatedMonsterStats


class GeneratedMonster(BaseModel):
    slot_index: int
    combat_role_name: str
    creature_archetype_name: str
    count: int
    is_boss: bool
    stats: CalculatedMonsterStats
    abilities: MonsterAbilitySet


def _flavor_to_input(flavor: AbilityFlavor) -> AbilityFlavorInput:
    """Convert an ORM AbilityFlavor (with relationships loaded) to AbilityFlavorInput."""
    return AbilityFlavorInput(
        id=flavor.id,
        name=flavor.name,
        damage_type=flavor.damage_type,
        role_ids=[m.combat_role_archetype_id for m in flavor.role_mappings],
        creature_ids=[m.creature_archetype_id for m in flavor.creature_mappings],
    )


def _load_profile(gm_profile_id: str, db: DBSession) -> GMProfile:
    profile: GMProfile | None = (
        db.query(GMProfile)
        .options(
            selectinload(GMProfile.lethality),
            selectinload(GMProfile.combat_duration),
            selectinload(GMProfile.action_economy),
            selectinload(GMProfile.hit_rate),
            selectinload(GMProfile.saving_throw),
            selectinload(GMProfile.minion),
            selectinload(GMProfile.warnings),
        )
        .filter(GMProfile.id == gm_profile_id)
        .first()
    )
    if profile is None:
        raise ValueError(f"GM profile not found: id={gm_profile_id!r}")
    return profile


def _load_flavors(db: DBSession) -> list[AbilityFlavorInput]:
    flavors: list[AbilityFlavor] = (
        db.query(AbilityFlavor)
        .options(
            selectinload(AbilityFlavor.role_mappings),
            selectinload(AbilityFlavor.creature_mappings),
        )
        .all()
    )
    return [_flavor_to_input(f) for f in flavors]
