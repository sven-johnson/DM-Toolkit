"""
Encounter Orchestrator — Task 2.5

Loader helpers shared with the Planned Combat service. The encounter-
generation pipeline these loaders originally supported (GenerateEncounterInput
/ GeneratedEncounter / generate_encounter(), and the GeneratedMonster shape
the D&D Beyond export used to format) was retired in the Combat Planner
rework (Tasks 5.1/5.2) in favor of the quickstart suggestion engine, the
Planned Combat builder, and the stat block/export views reading damage
sources and the primary turn directly.
"""
from __future__ import annotations

from sqlalchemy.orm import Session as DBSession, selectinload

from ...models import AbilityFlavor, GMProfile
from .ability_assignment import AbilityFlavorInput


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
