import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from app.models import Campaign, Character, CombatRoleArchetype, DamageSource, MonsterStatBlock


def _make_character(db, campaign_id: str | None = None) -> Character:
    if campaign_id is None:
        campaign = Campaign(id=str(uuid.uuid4()), name="Test Campaign")
        db.add(campaign)
        db.commit()
        campaign_id = campaign.id
    character = Character(id=str(uuid.uuid4()), campaign_id=campaign_id, name="Tom")
    db.add(character)
    db.commit()
    return character


def _make_monster(db) -> MonsterStatBlock:
    role = db.query(CombatRoleArchetype).filter(CombatRoleArchetype.name == "Test Role").first()
    if not role:
        role = CombatRoleArchetype(
            id=str(uuid.uuid4()),
            name="Test Role",
            action_weight=1.0,
            hp_share_tier="medium",
            ac_profile="medium",
            damage_profile="medium",
        )
        db.add(role)
        db.commit()
    monster = MonsterStatBlock(
        id=str(uuid.uuid4()),
        name="Test Monster",
        combat_role_archetype_id=role.id,
        level_tier=1,
        hp=20,
        ac=14,
        attack_bonus=4,
        save_dc=12,
    )
    db.add(monster)
    db.commit()
    return monster


# ---------------------------------------------------------------------------
# Owner CHECK constraint
# ---------------------------------------------------------------------------


def test_requires_exactly_one_owner_neither_fails(db):
    db.add(DamageSource(name="Dagger"))
    with pytest.raises(IntegrityError):
        db.commit()


def test_requires_exactly_one_owner_both_fails(db):
    character = _make_character(db)
    monster = _make_monster(db)
    db.add(DamageSource(name="Dagger", character_id=character.id, monster_stat_block_id=monster.id))
    with pytest.raises(IntegrityError):
        db.commit()


def test_character_owner_only_succeeds(db):
    character = _make_character(db)
    source = DamageSource(name="Dagger", character_id=character.id)
    db.add(source)
    db.commit()
    assert source.id is not None


def test_monster_owner_only_succeeds(db):
    monster = _make_monster(db)
    source = DamageSource(name="Claw", monster_stat_block_id=monster.id)
    db.add(source)
    db.commit()
    assert source.id is not None


# ---------------------------------------------------------------------------
# Per-owner unique name constraint
# ---------------------------------------------------------------------------


def test_duplicate_name_same_character_fails(db):
    character = _make_character(db)
    db.add(DamageSource(name="Dagger", character_id=character.id))
    db.commit()
    db.add(DamageSource(name="Dagger", character_id=character.id))
    with pytest.raises(IntegrityError):
        db.commit()


def test_same_name_different_owners_allowed(db):
    character = _make_character(db)
    monster = _make_monster(db)
    db.add(DamageSource(name="Dagger", character_id=character.id))
    db.add(DamageSource(name="Dagger", monster_stat_block_id=monster.id))
    db.commit()  # no error


def test_same_name_different_characters_allowed(db):
    campaign = Campaign(id=str(uuid.uuid4()), name="Shared Campaign")
    db.add(campaign)
    db.commit()
    c1 = _make_character(db, campaign_id=campaign.id)
    c2 = _make_character(db, campaign_id=campaign.id)
    db.add(DamageSource(name="Dagger", character_id=c1.id))
    db.add(DamageSource(name="Dagger", character_id=c2.id))
    db.commit()  # no error


# ---------------------------------------------------------------------------
# usage_type CHECK constraint
# ---------------------------------------------------------------------------


def test_invalid_usage_type_rejected(db):
    character = _make_character(db)
    db.add(DamageSource(name="Dagger", character_id=character.id, usage_type="not-a-real-type"))
    with pytest.raises(IntegrityError):
        db.commit()


def test_usage_type_defaults_to_at_will(db):
    character = _make_character(db)
    source = DamageSource(name="Dagger", character_id=character.id)
    db.add(source)
    db.commit()
    db.refresh(source)
    assert source.usage_type == "at_will"


# ---------------------------------------------------------------------------
# average_damage / dice_notation
# ---------------------------------------------------------------------------


def test_average_damage_1d4_plus_4(db):
    character = _make_character(db)
    source = DamageSource(
        name="Dagger", character_id=character.id,
        damage_dice_count=1, damage_die_size=4, flat_modifier=4,
    )
    db.add(source)
    db.commit()
    assert source.average_damage == 6.5
    assert source.dice_notation == "1d4+4"


def test_average_damage_2d8(db):
    character = _make_character(db)
    source = DamageSource(
        name="Greatsword", character_id=character.id,
        damage_dice_count=2, damage_die_size=8, flat_modifier=0,
    )
    db.add(source)
    db.commit()
    assert source.average_damage == 9.0
    assert source.dice_notation == "2d8"


def test_average_damage_negative_modifier(db):
    character = _make_character(db)
    source = DamageSource(
        name="Weak Strike", character_id=character.id,
        damage_dice_count=3, damage_die_size=6, flat_modifier=-1,
    )
    db.add(source)
    db.commit()
    assert source.average_damage == 9.5
    assert source.dice_notation == "3d6-1"


def test_average_damage_zero_dice_flat_only(db):
    character = _make_character(db)
    source = DamageSource(
        name="Guaranteed Hit", character_id=character.id,
        damage_dice_count=0, damage_die_size=6, flat_modifier=5,
    )
    db.add(source)
    db.commit()
    assert source.average_damage == 5.0
    assert source.dice_notation == "5"


def test_average_override_wins(db):
    character = _make_character(db)
    source = DamageSource(
        name="Oddity", character_id=character.id,
        damage_dice_count=1, damage_die_size=4, flat_modifier=4,
        average_override=100.0,
    )
    db.add(source)
    db.commit()
    assert source.average_damage == 100.0
    # dice_notation still reflects the underlying dice, independent of the override
    assert source.dice_notation == "1d4+4"


def test_die_size_out_of_range_rejected(db):
    character = _make_character(db)
    db.add(DamageSource(
        name="Impossible Die", character_id=character.id,
        damage_dice_count=1, damage_die_size=101, flat_modifier=0,
    ))
    with pytest.raises(IntegrityError):
        db.commit()
