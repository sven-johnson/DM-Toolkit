"""Service layer for resolving a saved_encounter_monster entry (Combat Planner rework Task 1.3).

Converts ORM objects to the pure resolve_monster() calculator's input shapes.
This is the only place in this pipeline that touches the database.
"""
from __future__ import annotations

from sqlalchemy.orm import Session as DBSession, selectinload

from ...models import CharacterCombatTurn, MonsterStatBlock, SavedEncounterMonster
from ...monster_factory_schemas import CombatStatBlockOut, DamageSourceRead, MonsterStatBlockOut
from ..calculators.derived_actions import (
    DerivedActionSource,
    DerivedActionTurnEntry,
    build_derived_actions_text,
)
from ..calculators.resolve_monster import (
    LibraryMonsterInput,
    MonsterOverrideInput,
    ResolvedMonster,
    resolve_monster,
)
from ..export.dndbeyond import DnDBeyondExport, generate_dndbeyond_export_from_derived
from .character_combat_service import get_turn_summary, resolve_monster_primary_turn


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


# ── Derived actions text (relocated from the monster_factory router so the
# combat stat block / export builders below can share it too) ───────────────

def primary_standard_turn(monster_id: str, db: DBSession) -> CharacterCombatTurn | None:
    """The monster's manually-flagged primary standard turn, if any.

    Deliberately simpler than resolve_monster_primary_turn's auto/manual
    handling above -- the Actions section's multiattack line needs one real
    turn's line items to group, which an auto-derived "virtual" turn doesn't
    always have. This matches the Monster Library detail view's existing
    derived-actions behavior (Task 3.2), unchanged by Task 5.2.
    """
    return (
        db.query(CharacterCombatTurn)
        .options(selectinload(CharacterCombatTurn.line_items))
        .filter(
            CharacterCombatTurn.monster_stat_block_id == monster_id,
            CharacterCombatTurn.turn_type == "standard",
            CharacterCombatTurn.is_primary == True,  # noqa: E712
        )
        .first()
    )


def turn_entries_grouped(turn: CharacterCombatTurn) -> list[DerivedActionTurnEntry]:
    grouped: dict[str, int] = {}
    order: list[str] = []
    for li in sorted(turn.line_items, key=lambda li: (li.sort_order, li.id)):
        name = li.entry_name
        if name not in grouped:
            grouped[name] = 0
            order.append(name)
        grouped[name] += li.quantity
    return [DerivedActionTurnEntry(name=n, quantity=grouped[n]) for n in order]


def derived_action_sources(monster: MonsterStatBlock) -> list[DerivedActionSource]:
    sources = sorted(monster.damage_sources, key=lambda s: (s.sort_order, s.id))
    return [
        DerivedActionSource(
            name=s.name, kind=s.kind, range_text=s.range_text, attack_bonus=s.attack_bonus,
            save_dc=s.save_dc, save_ability=s.save_ability, damage_type=s.damage_type,
            average_damage=s.average_damage, dice_notation=s.dice_notation,
        )
        for s in sources
    ]


def _combat_context(entry: SavedEncounterMonster, db: DBSession):
    """Shared resolution step for build_combat_stat_block/build_combat_dndbeyond_export."""
    monster = entry.monster_stat_block
    resolved = resolve_saved_encounter_monster(entry, db)
    turn = primary_standard_turn(monster.id, db)
    turn_entries = turn_entries_grouped(turn) if turn else []
    sources = derived_action_sources(monster)
    overrides_applied = any(
        f.provenance == "override"
        for f in (resolved.name, resolved.hp_each, resolved.ac, resolved.attack_bonus)
    )
    return monster, resolved, turn, turn_entries, sources, overrides_applied


def build_combat_stat_block(entry: SavedEncounterMonster, db: DBSession) -> CombatStatBlockOut:
    """The override-resolved stat block for one combat entry (Combat Planner
    rework Task 5.2) -- used by both a planned combat's entry view and the
    scene enemy linked to it."""
    monster, resolved, turn, turn_entries, sources, overrides_applied = _combat_context(entry, db)
    turn_summary = get_turn_summary(turn.id, db) if turn else None
    actions_text = build_derived_actions_text(
        monster_name=str(resolved.name.value),
        monster_attack_bonus=int(resolved.attack_bonus.value),
        damage_sources=sources,
        primary_turn_entries=turn_entries,
    )
    base = MonsterStatBlockOut.model_validate(monster, from_attributes=True)
    damage_sources = sorted(monster.damage_sources, key=lambda s: (s.sort_order, s.id))
    return CombatStatBlockOut(
        **{
            **base.model_dump(),
            "name": resolved.name.value,
            "hp": resolved.hp_each.value,
            "ac": resolved.ac.value,
            "attack_bonus": resolved.attack_bonus.value,
            "damage_per_round": resolved.damage_per_round.value,
        },
        damage_sources=[DamageSourceRead.model_validate(s) for s in damage_sources],
        primary_turn=turn_summary,
        derived_actions_text=actions_text,
        overrides_applied=overrides_applied,
        encounter_id=entry.saved_encounter_id,
        entry_id=entry.id,
    )


def build_combat_dndbeyond_export(entry: SavedEncounterMonster, db: DBSession) -> DnDBeyondExport:
    """D&D Beyond export for one combat entry, from the same derived data and
    override-resolved values as build_combat_stat_block (Task 5.2)."""
    monster, resolved, _turn, turn_entries, sources, _overrides_applied = _combat_context(entry, db)
    return generate_dndbeyond_export_from_derived(
        monster=monster,
        name=str(resolved.name.value),
        hp=int(resolved.hp_each.value),
        ac=int(resolved.ac.value),
        attack_bonus=int(resolved.attack_bonus.value),
        damage_sources=sources,
        primary_turn_entries=turn_entries,
    )
