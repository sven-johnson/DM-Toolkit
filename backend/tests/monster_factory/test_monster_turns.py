import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from app.models import (
    Campaign,
    Character,
    CharacterCombatTurn,
    CharacterCombatTurnLineItem,
    CombatRoleArchetype,
    DamageSource,
    MonsterStatBlock,
)
from app.monster_factory.services.character_combat_service import (
    enforce_primary_turn,
    resolve_monster_primary_turn,
    validate_line_item_owner,
)


def _make_character(db) -> Character:
    campaign = Campaign(id=str(uuid.uuid4()), name="Test Campaign")
    db.add(campaign)
    db.commit()
    character = Character(id=str(uuid.uuid4()), campaign_id=campaign.id, name="Tom")
    db.add(character)
    db.commit()
    return character


def _make_monster(db, primary_turn_mode: str = "auto") -> MonsterStatBlock:
    role = db.query(CombatRoleArchetype).filter(CombatRoleArchetype.name == "Test Role").first()
    if not role:
        role = CombatRoleArchetype(
            id=str(uuid.uuid4()), name="Test Role", action_weight=1.0,
            hp_share_tier="medium", ac_profile="medium", damage_profile="medium",
        )
        db.add(role)
        db.commit()
    monster = MonsterStatBlock(
        id=str(uuid.uuid4()), name="Test Monster", combat_role_archetype_id=role.id,
        level_tier=1, hp=20, ac=14, attack_bonus=4, save_dc=12,
        primary_turn_mode=primary_turn_mode,
    )
    db.add(monster)
    db.commit()
    return monster


def _make_source(db, owner_id: str, owner_field: str, name: str, average_override: float, usage_type: str = "at_will") -> DamageSource:
    source = DamageSource(name=name, average_override=average_override, usage_type=usage_type, **{owner_field: owner_id})
    db.add(source)
    db.commit()
    return source


def _make_turn(db, owner_id: str, owner_field: str, turn_type: str, is_primary: bool = False, sort_order: int = 0) -> CharacterCombatTurn:
    turn = CharacterCombatTurn(
        name="Turn", turn_type=turn_type, is_primary=is_primary, sort_order=sort_order,
        **{owner_field: owner_id},
    )
    db.add(turn)
    db.commit()
    return turn


# ---------------------------------------------------------------------------
# Owner CHECK constraint on turns + turn_type-matches-owner
# ---------------------------------------------------------------------------


def test_turn_requires_exactly_one_owner(db):
    db.add(CharacterCombatTurn(name="X", turn_type="nova"))
    with pytest.raises(IntegrityError):
        db.commit()


def test_monster_turn_type_must_be_standard_or_variant(db):
    monster = _make_monster(db)
    db.add(CharacterCombatTurn(name="X", turn_type="nova", monster_stat_block_id=monster.id))
    with pytest.raises(IntegrityError):
        db.commit()


def test_character_turn_type_must_be_nova_sustained_or_variant(db):
    character = _make_character(db)
    db.add(CharacterCombatTurn(name="X", turn_type="standard", character_id=character.id))
    with pytest.raises(IntegrityError):
        db.commit()


def test_monster_standard_turn_allowed(db):
    monster = _make_monster(db)
    turn = CharacterCombatTurn(name="Standard", turn_type="standard", monster_stat_block_id=monster.id)
    db.add(turn)
    db.commit()
    assert turn.id is not None


# ---------------------------------------------------------------------------
# Source-backed line items: resolved values, quantity multiplier
# ---------------------------------------------------------------------------


def test_source_backed_entry_resolves_name_and_average(db):
    character = _make_character(db)
    source = _make_source(db, character.id, "character_id", "Dagger", average_override=6.5)
    turn = _make_turn(db, character.id, "character_id", "nova")
    item = CharacterCombatTurnLineItem(turn_id=turn.id, damage_source_id=source.id, quantity=1)
    db.add(item)
    db.commit()
    db.refresh(item)

    assert item.entry_name == "Dagger"
    assert item.entry_average == 6.5
    assert item.entry_subtotal == 6.5


def test_source_backed_entry_quantity_multiplies_subtotal(db):
    character = _make_character(db)
    source = _make_source(db, character.id, "character_id", "Arcane Burst", average_override=19.5)
    turn = _make_turn(db, character.id, "character_id", "nova")
    item = CharacterCombatTurnLineItem(turn_id=turn.id, damage_source_id=source.id, quantity=3)
    db.add(item)
    db.commit()
    db.refresh(item)

    assert item.entry_subtotal == pytest.approx(58.5)


def test_manual_entry_still_works(db):
    character = _make_character(db)
    turn = _make_turn(db, character.id, "character_id", "nova")
    item = CharacterCombatTurnLineItem(turn_id=turn.id, name="Custom Hit", average_damage=12.0, quantity=1)
    db.add(item)
    db.commit()
    db.refresh(item)

    assert item.entry_name == "Custom Hit"
    assert item.entry_average == 12.0
    assert item.entry_subtotal == 12.0


def test_line_item_requires_source_or_manual_fields(db):
    character = _make_character(db)
    turn = _make_turn(db, character.id, "character_id", "nova")
    db.add(CharacterCombatTurnLineItem(turn_id=turn.id))  # neither source nor name+average
    with pytest.raises(IntegrityError):
        db.commit()


def test_line_item_quantity_must_be_at_least_one(db):
    character = _make_character(db)
    turn = _make_turn(db, character.id, "character_id", "nova")
    db.add(CharacterCombatTurnLineItem(
        turn_id=turn.id, name="Custom", average_damage=5.0, quantity=0,
    ))
    with pytest.raises(IntegrityError):
        db.commit()


# ---------------------------------------------------------------------------
# Cross-owner reference rejected
# ---------------------------------------------------------------------------


def test_cross_owner_reference_rejected_character_turn_monster_source(db):
    character = _make_character(db)
    monster = _make_monster(db)
    monster_source = _make_source(db, monster.id, "monster_stat_block_id", "Claw", average_override=10.0)
    turn = _make_turn(db, character.id, "character_id", "nova")

    with pytest.raises(ValueError):
        validate_line_item_owner(turn, monster_source)


def test_same_owner_reference_accepted(db):
    character = _make_character(db)
    source = _make_source(db, character.id, "character_id", "Dagger", average_override=6.5)
    turn = _make_turn(db, character.id, "character_id", "nova")

    validate_line_item_owner(turn, source)  # does not raise


# ---------------------------------------------------------------------------
# Primary turn uniqueness (generalized to monsters)
# ---------------------------------------------------------------------------


def test_monster_primary_turn_uniqueness(db):
    monster = _make_monster(db, primary_turn_mode="manual")
    turn_a = _make_turn(db, monster.id, "monster_stat_block_id", "standard", is_primary=True)
    turn_b = CharacterCombatTurn(
        name="B", turn_type="standard", monster_stat_block_id=monster.id, is_primary=True,
    )
    db.add(turn_b)
    db.commit()

    enforce_primary_turn(
        db, character_id=None, monster_stat_block_id=monster.id,
        turn_type="standard", exclude_turn_id=turn_b.id,
    )
    db.commit()
    db.refresh(turn_a)

    assert turn_a.is_primary is False
    assert turn_b.is_primary is True


# ---------------------------------------------------------------------------
# resolve_monster_primary_turn: auto vs manual, recompute on edit
# ---------------------------------------------------------------------------


def test_resolve_auto_mode_picks_highest_at_will_turn(db):
    monster = _make_monster(db, primary_turn_mode="auto")
    source = _make_source(db, monster.id, "monster_stat_block_id", "Arcane Burst", average_override=19.5)
    turn = _make_turn(db, monster.id, "monster_stat_block_id", "standard")
    db.add(CharacterCombatTurnLineItem(turn_id=turn.id, damage_source_id=source.id, quantity=3))
    db.commit()

    resolved = resolve_monster_primary_turn(monster.id, db)

    assert resolved.mode == "auto"
    assert resolved.total == pytest.approx(58.5)
    assert resolved.turn_id == turn.id


def test_resolve_auto_mode_no_candidates(db):
    monster = _make_monster(db, primary_turn_mode="auto")
    resolved = resolve_monster_primary_turn(monster.id, db)
    assert resolved.mode == "auto"
    assert resolved.total == 0.0
    assert resolved.name is None


def test_resolve_recomputes_when_a_source_changes(db):
    monster = _make_monster(db, primary_turn_mode="auto")
    source = _make_source(db, monster.id, "monster_stat_block_id", "Claw", average_override=10.0)
    turn = _make_turn(db, monster.id, "monster_stat_block_id", "standard")
    db.add(CharacterCombatTurnLineItem(turn_id=turn.id, damage_source_id=source.id, quantity=1))
    db.commit()

    first = resolve_monster_primary_turn(monster.id, db)
    assert first.total == pytest.approx(10.0)

    source.average_override = 25.0
    db.commit()

    second = resolve_monster_primary_turn(monster.id, db)
    assert second.total == pytest.approx(25.0)


def test_switch_to_manual_and_back_to_auto(db):
    monster = _make_monster(db, primary_turn_mode="auto")
    auto_source = _make_source(db, monster.id, "monster_stat_block_id", "Claw", average_override=10.0)
    auto_turn = _make_turn(db, monster.id, "monster_stat_block_id", "standard")
    db.add(CharacterCombatTurnLineItem(turn_id=auto_turn.id, damage_source_id=auto_source.id, quantity=1))
    db.commit()

    manual_turn = _make_turn(db, monster.id, "monster_stat_block_id", "variant", is_primary=True, sort_order=1)
    db.add(CharacterCombatTurnLineItem(turn_id=manual_turn.id, name="Pinned", average_damage=99.0, quantity=1))
    db.commit()

    # Still in auto mode: ignores the pinned is_primary flag, picks the highest at-will turn.
    resolved = resolve_monster_primary_turn(monster.id, db)
    assert resolved.mode == "auto"
    assert resolved.total == pytest.approx(10.0)

    # Switch to manual: the pinned turn now wins.
    monster.primary_turn_mode = "manual"
    db.commit()
    resolved = resolve_monster_primary_turn(monster.id, db)
    assert resolved.mode == "manual"
    assert resolved.total == pytest.approx(99.0)
    assert resolved.turn_id == manual_turn.id

    # Switch back to auto: recomputes from sources/turns again, ignoring is_primary.
    monster.primary_turn_mode = "auto"
    db.commit()
    resolved = resolve_monster_primary_turn(monster.id, db)
    assert resolved.mode == "auto"
    assert resolved.total == pytest.approx(10.0)


def test_resolve_auto_mode_manual_entry_never_outranks_at_will_sources(db):
    """A hand-typed manual entry has no usage_type signal and must not win
    the Auto Turn over a genuine at-will source, even if its total is higher."""
    monster = _make_monster(db, primary_turn_mode="auto")
    source = _make_source(db, monster.id, "monster_stat_block_id", "Claw", average_override=10.0)
    at_will_turn = _make_turn(db, monster.id, "monster_stat_block_id", "standard", sort_order=0)
    db.add(CharacterCombatTurnLineItem(turn_id=at_will_turn.id, damage_source_id=source.id, quantity=1))

    manual_turn = _make_turn(db, monster.id, "monster_stat_block_id", "variant", sort_order=1)
    db.add(CharacterCombatTurnLineItem(turn_id=manual_turn.id, name="Note", average_damage=99.0, quantity=1))
    db.commit()

    resolved = resolve_monster_primary_turn(monster.id, db)

    assert resolved.mode == "auto"
    assert resolved.turn_id == at_will_turn.id
    assert resolved.total == pytest.approx(10.0)


def test_resolve_manual_mode_with_no_primary_set(db):
    monster = _make_monster(db, primary_turn_mode="manual")
    resolved = resolve_monster_primary_turn(monster.id, db)
    assert resolved.mode == "manual"
    assert resolved.total == 0.0
    assert resolved.name is None
