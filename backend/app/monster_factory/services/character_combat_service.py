"""Service layer for character combat profiles.

Connects the DB layer to the rule system abstraction layer.
Nova and sustained damage are computed from the character's primary
turn templates (CharacterCombatTurn with is_primary=True).
"""
from __future__ import annotations

from dataclasses import dataclass, field

from pydantic import BaseModel
from sqlalchemy.orm import Session as DBSession, selectinload

from ...models import (
    Campaign,
    Character,
    CharacterCombatTurn,
    CharacterCombatTurnLineItem,
    CharacterSkill as CharacterSkillORM,
    CharacterStat as CharacterStatORM,
    DamageSource,
    MonsterStatBlock,
)
from ...rule_system_helpers import get_campaign_rule_system
from ...rule_systems.base import (
    CharacterCombatProfile,
    SkillProficiency,
)
from ...rule_systems.loader import get_rule_system
from ..calculators.auto_turn import (
    AutoTurnCandidate,
    AutoTurnLineItemInput,
    AutoTurnSourceInput,
    AutoTurnTurnInput,
    derive_auto_turn,
)
from ..calculators.damage_sources import (
    BreakdownEntry,
    breakdown_text as compute_breakdown_text,
    parse_dice_notation,
)


# ── Turn summary schemas ──────────────────────────────────────────────────────

class TurnLineItemSummary(BaseModel):
    id: int
    damage_source_id: int | None = None
    name: str              # resolved: source name when source-backed, else the row's own name
    dice_notation: str | None  # resolved: source dice notation when source-backed, else the row's own
    average_damage: float  # resolved: source average when source-backed, else the row's own average
    quantity: int = 1
    is_bonus_action: bool
    notes: str | None
    sort_order: int


class CharacterTurnSummary(BaseModel):
    id: int
    name: str
    turn_type: str
    is_primary: bool
    notes: str | None
    sort_order: int
    line_items: list[TurnLineItemSummary]
    turn_total: float   # sum of line_item.entry_subtotal
    breakdown_text: str


# ── Party summary dataclass ───────────────────────────────────────────────────

@dataclass
class PartySummary:
    campaign_id: str
    rule_system_slug: str
    characters: list[CharacterCombatProfile]
    party_size: int
    avg_level: float
    avg_hp: float
    total_hp: int
    lowest_hp: int
    avg_ac: float
    party_nova: float
    party_sustained: float
    has_complete_data: bool
    incomplete_characters: list[str] = field(default_factory=list)


# ── Helpers ───────────────────────────────────────────────────────────────────

def _has_complete_data(character_id: str, db: DBSession) -> bool:
    """A character has complete data when they have a primary nova turn
    AND a primary sustained turn."""
    primary_turns = (
        db.query(CharacterCombatTurn)
        .filter(
            CharacterCombatTurn.character_id == character_id,
            CharacterCombatTurn.is_primary.is_(True),
        )
        .all()
    )
    types_with_primary = {t.turn_type for t in primary_turns}
    return "nova" in types_with_primary and "sustained" in types_with_primary


def _sum_primary_turn(
    turns: list[CharacterCombatTurn],
    turn_type: str,
) -> float:
    """Return the sum of resolved entry subtotals for the primary turn of the given type.

    Resolved means: source-backed entries use the damage source's average x
    quantity; manual entries use their own stored average x quantity (quantity
    defaults to 1, so this is unchanged for existing manual-entry data).
    """
    for turn in turns:
        if turn.turn_type == turn_type and turn.is_primary:
            return sum(item.entry_subtotal for item in turn.line_items)
    return 0.0


# ── Public functions ──────────────────────────────────────────────────────────

def _build_turn_summary(turn: CharacterCombatTurn) -> CharacterTurnSummary:
    items = sorted(turn.line_items, key=lambda li: (li.sort_order, li.id))
    line_items = [
        TurnLineItemSummary(
            id=li.id,
            damage_source_id=li.damage_source_id,
            name=li.entry_name,
            dice_notation=li.entry_dice_notation,
            average_damage=li.entry_average,
            quantity=li.quantity,
            is_bonus_action=li.is_bonus_action,
            notes=li.notes,
            sort_order=li.sort_order,
        )
        for li in items
    ]
    breakdown_entries = [
        BreakdownEntry(name=li.entry_name, average=li.entry_average, quantity=li.quantity)
        for li in items
    ]
    return CharacterTurnSummary(
        id=turn.id,
        name=turn.name,
        turn_type=turn.turn_type,
        is_primary=turn.is_primary,
        notes=turn.notes,
        sort_order=turn.sort_order,
        line_items=line_items,
        turn_total=sum(li.entry_subtotal for li in items),
        breakdown_text=compute_breakdown_text(breakdown_entries),
    )


def get_character_turns(
    character_id: str,
    db: DBSession,
) -> list[CharacterTurnSummary]:
    """Return all combat turns for a character, ordered by sort_order."""
    turns = (
        db.query(CharacterCombatTurn)
        .options(selectinload(CharacterCombatTurn.line_items))
        .filter(CharacterCombatTurn.character_id == character_id)
        .order_by(CharacterCombatTurn.sort_order, CharacterCombatTurn.id)
        .all()
    )
    return [_build_turn_summary(turn) for turn in turns]


def get_turn_summary(turn_id: int, db: DBSession) -> CharacterTurnSummary:
    """Reload a single turn (either owner) with resolved line-item values.

    Callers must verify ownership themselves before calling this -- it loads
    by id only, matching how combat.py and the monster turn endpoints already
    load-then-verify via their own _get_turn_or_404 helpers.
    """
    turn = (
        db.query(CharacterCombatTurn)
        .options(selectinload(CharacterCombatTurn.line_items))
        .filter(CharacterCombatTurn.id == turn_id)
        .first()
    )
    if turn is None:
        raise ValueError(f"Turn not found: {turn_id!r}")
    return _build_turn_summary(turn)


class ConvertManualResult(BaseModel):
    converted: list[int]
    skipped: list[int]
    created_sources: list[str]


def convert_manual_entries_for_owner(
    db: DBSession,
    *,
    character_id: str | None = None,
    monster_stat_block_id: str | None = None,
) -> ConvertManualResult:
    """Group an owner's manual (non-source-backed) line items by name, create or
    reuse a damage source per group, and relink them at quantity 1. Entries whose
    dice_notation can't be parsed are left alone and reported in `skipped`.

    Exactly one of character_id / monster_stat_block_id must be given.
    """
    assert (character_id is None) != (monster_stat_block_id is None), (
        "Provide exactly one of character_id or monster_stat_block_id"
    )
    owner_turn_filter = (
        CharacterCombatTurn.character_id == character_id
        if character_id is not None
        else CharacterCombatTurn.monster_stat_block_id == monster_stat_block_id
    )
    owner_source_filter = (
        DamageSource.character_id == character_id
        if character_id is not None
        else DamageSource.monster_stat_block_id == monster_stat_block_id
    )

    manual_items = (
        db.query(CharacterCombatTurnLineItem)
        .join(CharacterCombatTurn, CharacterCombatTurnLineItem.turn_id == CharacterCombatTurn.id)
        .filter(owner_turn_filter, CharacterCombatTurnLineItem.damage_source_id.is_(None))
        .all()
    )

    skipped: list[int] = []
    order: list[str] = []
    groups: dict[str, list[CharacterCombatTurnLineItem]] = {}
    for li in manual_items:
        parsed = parse_dice_notation(li.dice_notation) if li.dice_notation else None
        if parsed is None:
            skipped.append(li.id)
            continue
        if li.name not in groups:
            groups[li.name] = []
            order.append(li.name)
        groups[li.name].append(li)

    converted: list[int] = []
    created_sources: list[str] = []
    for name in order:
        items = groups[name]
        source = db.query(DamageSource).filter(owner_source_filter, DamageSource.name == name).first()
        if source is None:
            dice_count, die_size, flat_modifier = parse_dice_notation(items[0].dice_notation)
            source = DamageSource(
                character_id=character_id,
                monster_stat_block_id=monster_stat_block_id,
                name=name,
                damage_dice_count=dice_count,
                damage_die_size=die_size,
                flat_modifier=flat_modifier,
            )
            db.add(source)
            db.flush()
            created_sources.append(name)
        for li in items:
            li.damage_source_id = source.id
            li.quantity = 1
            li.name = None
            li.average_damage = None
            li.dice_notation = None
            converted.append(li.id)

    db.commit()
    return ConvertManualResult(converted=converted, skipped=skipped, created_sources=created_sources)


def load_character_combat_profile(
    character_id: str,
    db: DBSession,
) -> CharacterCombatProfile:
    """Load and assemble a CharacterCombatProfile for a single character."""
    character = db.query(Character).filter(Character.id == character_id).first()
    if character is None:
        raise ValueError(f"Character not found: {character_id!r}")

    rs_orm = get_campaign_rule_system(character.campaign_id, db)
    rule_system = get_rule_system(rs_orm.slug)

    # Load ability scores and skill proficiencies
    stat_records = (
        db.query(CharacterStatORM)
        .options(selectinload(CharacterStatORM.stat_definition))
        .filter(CharacterStatORM.character_id == character_id)
        .all()
    )
    stat_values: dict[str, int] = {
        r.stat_definition.slug: r.value for r in stat_records
    }

    skill_records = (
        db.query(CharacterSkillORM)
        .options(selectinload(CharacterSkillORM.skill_definition))
        .filter(CharacterSkillORM.character_id == character_id)
        .all()
    )
    skill_proficiencies: dict[str, str] = {
        r.skill_definition.slug: r.proficiency_type for r in skill_records
    }

    # Load combat turns with line items
    turns = (
        db.query(CharacterCombatTurn)
        .options(selectinload(CharacterCombatTurn.line_items))
        .filter(CharacterCombatTurn.character_id == character_id)
        .all()
    )

    nova_damage      = _sum_primary_turn(turns, "nova")
    sustained_damage = _sum_primary_turn(turns, "sustained")

    return rule_system.build_character_combat_profile(
        character_id=character.id,
        character_name=character.name,
        level=character.level,
        max_hp=character.max_hp,
        armor_class=character.ac,
        stat_values=stat_values,
        skill_proficiencies=skill_proficiencies,
        nova_damage=nova_damage,
        sustained_damage=sustained_damage,
    )


def load_campaign_combat_profiles(
    campaign_id: str,
    db: DBSession,
) -> list[CharacterCombatProfile]:
    """Load combat profiles for all characters in a campaign, ordered by name."""
    characters = (
        db.query(Character)
        .filter(Character.campaign_id == campaign_id)
        .order_by(Character.name)
        .all()
    )
    return [load_character_combat_profile(c.id, db) for c in characters]


def get_campaign_party_summary(
    campaign_id: str,
    db: DBSession,
) -> PartySummary:
    """Compute a full PartySummary for a campaign's characters."""
    campaign = db.query(Campaign).filter(Campaign.id == campaign_id).first()
    if campaign is None:
        raise ValueError(f"Campaign not found: {campaign_id!r}")

    rs_orm = get_campaign_rule_system(campaign_id, db)
    rs_slug = rs_orm.slug

    characters = (
        db.query(Character)
        .filter(Character.campaign_id == campaign_id)
        .order_by(Character.name)
        .all()
    )

    if not characters:
        return PartySummary(
            campaign_id=campaign_id,
            rule_system_slug=rs_slug,
            characters=[],
            party_size=0,
            avg_level=0.0,
            avg_hp=0.0,
            total_hp=0,
            lowest_hp=0,
            avg_ac=0.0,
            party_nova=0.0,
            party_sustained=0.0,
            has_complete_data=False,
            incomplete_characters=[],
        )

    profiles: list[CharacterCombatProfile] = []
    incomplete: list[str] = []

    for char in characters:
        profile = load_character_combat_profile(char.id, db)
        profiles.append(profile)
        if not _has_complete_data(char.id, db):
            incomplete.append(char.name)

    n = len(profiles)
    total_hp  = sum(p.max_hp for p in profiles)
    total_ac  = sum(p.armor_class for p in profiles)
    total_lvl = sum(p.level for p in profiles)
    lowest_hp = min(p.max_hp for p in profiles)

    return PartySummary(
        campaign_id=campaign_id,
        rule_system_slug=rs_slug,
        characters=profiles,
        party_size=n,
        avg_level=total_lvl / n,
        avg_hp=total_hp / n,
        total_hp=total_hp,
        lowest_hp=lowest_hp,
        avg_ac=total_ac / n,
        party_nova=sum(p.nova_damage for p in profiles),
        party_sustained=sum(p.sustained_damage_per_round for p in profiles),
        has_complete_data=len(incomplete) == 0,
        incomplete_characters=incomplete,
    )


# ── Primary-turn enforcement (generalized to either owner) ───────────────────

def enforce_primary_turn(
    db: DBSession,
    *,
    character_id: str | None,
    monster_stat_block_id: str | None,
    turn_type: str,
    exclude_turn_id: int,
) -> None:
    """Unset is_primary on every other turn of the same owner and turn_type.

    Generalizes combat.py's character-only _enforce_primary to either owner.
    Exactly one of character_id/monster_stat_block_id must be given — same
    one-owner rule as the table's CHECK constraint.
    """
    query = db.query(CharacterCombatTurn).filter(
        CharacterCombatTurn.turn_type == turn_type,
        CharacterCombatTurn.id != exclude_turn_id,
    )
    if character_id is not None:
        query = query.filter(CharacterCombatTurn.character_id == character_id)
    else:
        query = query.filter(CharacterCombatTurn.monster_stat_block_id == monster_stat_block_id)
    query.update({"is_primary": False}, synchronize_session=False)


def validate_line_item_owner(turn: CharacterCombatTurn, damage_source: DamageSource) -> None:
    """Raise if a damage source does not belong to the same owner as the turn."""
    if turn.character_id is not None:
        if damage_source.character_id != turn.character_id:
            raise ValueError("Damage source does not belong to this turn's character")
    else:
        if damage_source.monster_stat_block_id != turn.monster_stat_block_id:
            raise ValueError("Damage source does not belong to this turn's monster")


# ── Monster Auto Turn resolution ──────────────────────────────────────────────

class ResolvedMonsterTurn(BaseModel):
    """The monster's effective primary turn for this round, however it was derived."""

    mode: str  # "auto" | "manual"
    name: str | None
    total: float
    turn_id: int | None = None
    source_id: int | None = None


def resolve_monster_primary_turn(monster_stat_block_id: str, db: DBSession) -> ResolvedMonsterTurn:
    """Resolve a monster's primary turn.

    Manual mode: whichever turn has is_primary=True (or none, if none is set).
    Auto mode: recomputed fresh via derive_auto_turn from the monster's own
    turns and at_will damage sources — never trusts a stored is_primary flag,
    since auto mode is meant to track source/turn edits automatically.
    """
    monster = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_stat_block_id).first()
    if monster is None:
        raise ValueError(f"Monster not found: {monster_stat_block_id!r}")

    turns = (
        db.query(CharacterCombatTurn)
        .options(selectinload(CharacterCombatTurn.line_items))
        .filter(CharacterCombatTurn.monster_stat_block_id == monster_stat_block_id)
        .all()
    )

    if monster.primary_turn_mode == "manual":
        for turn in turns:
            if turn.is_primary:
                return ResolvedMonsterTurn(
                    mode="manual",
                    name=turn.name,
                    total=sum(li.entry_subtotal for li in turn.line_items),
                    turn_id=turn.id,
                )
        return ResolvedMonsterTurn(mode="manual", name=None, total=0.0)

    sources = (
        db.query(DamageSource)
        .filter(DamageSource.monster_stat_block_id == monster_stat_block_id)
        .all()
    )

    turn_inputs = [
        AutoTurnTurnInput(
            turn_id=t.id,
            sort_order=t.sort_order,
            line_items=[
                AutoTurnLineItemInput(
                    damage_source_id=li.damage_source_id,
                    # Manual (non-source-backed) entries have no usage_type signal.
                    # Default to excluded, not included — the spec's at-will rule is
                    # entirely source-driven, and a hand-typed entry shouldn't silently
                    # win the Auto Turn over genuine at-will sources.
                    is_at_will=(li.damage_source.usage_type == "at_will") if li.damage_source else False,
                    average=li.entry_average,
                    quantity=li.quantity,
                )
                for li in t.line_items
            ],
        )
        for t in turns
    ]
    standalone_inputs = [
        AutoTurnSourceInput(source_id=s.id, sort_order=s.sort_order, average=s.average_damage)
        for s in sources
        if s.usage_type == "at_will"
    ]

    result: AutoTurnCandidate | None = derive_auto_turn(turn_inputs, standalone_inputs)
    if result is None:
        return ResolvedMonsterTurn(mode="auto", name=None, total=0.0)

    if result.kind == "turn":
        turn = next(t for t in turns if t.id == result.turn_id)
        return ResolvedMonsterTurn(mode="auto", name=turn.name, total=result.total, turn_id=turn.id)

    source = next(s for s in sources if s.id == result.source_id)
    return ResolvedMonsterTurn(mode="auto", name=source.name, total=result.total, source_id=source.id)
