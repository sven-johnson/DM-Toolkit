import uuid

from app.models import (
    CharacterCombatTurn,
    CombatRoleArchetype,
    DamageSource,
    MonsterStatBlock,
)
from scripts.migrate_legacy_monster_actions import run


def _make_role(db) -> CombatRoleArchetype:
    role = CombatRoleArchetype(
        id=str(uuid.uuid4()), name="Test Role", action_weight=1.0,
        hp_share_tier="medium", ac_profile="medium", damage_profile="medium",
    )
    db.add(role)
    db.commit()
    return role


def _make_monster(db, actions, **overrides) -> MonsterStatBlock:
    role = _make_role(db)
    base = dict(
        id=str(uuid.uuid4()), name="Test Monster", combat_role_archetype_id=role.id,
        level_tier=1, hp=20, ac=14, attack_bonus=4, save_dc=12, actions=actions,
    )
    base.update(overrides)
    monster = MonsterStatBlock(**base)
    db.add(monster)
    db.commit()
    return monster


_BITE = dict(
    name="Bite", damage_dice="1d8", damage_bonus=3, damage_type="piercing",
    attack_bonus=5, range="5 ft.", description="A bite.",
)
_CLAW = dict(
    name="Claw", damage_dice="1d6", damage_bonus=2, damage_type="slashing",
    attack_bonus=4, range="5 ft.", description="A claw swipe.",
)
_GRAPPLE = dict(
    name="Grapple", damage_dice="—", damage_bonus=0, damage_type="none",
    attack_bonus=4, range="5 ft.", description="A grapple attempt.",
)


def test_dry_run_does_not_commit(db):
    monster = _make_monster(db, actions=[_BITE])
    run(db, apply=False)

    db.expire_all()
    refreshed = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster.id).first()
    assert refreshed.origin == "manual"
    assert db.query(DamageSource).count() == 0


def test_apply_creates_damage_source_for_single_action_and_no_turn(db):
    monster = _make_monster(db, actions=[_BITE])
    run(db, apply=True)

    db.expire_all()
    refreshed = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster.id).first()
    assert refreshed.origin == "legacy"
    sources = db.query(DamageSource).filter(DamageSource.monster_stat_block_id == monster.id).all()
    assert len(sources) == 1
    assert sources[0].name == "Bite"
    assert sources[0].damage_dice_count == 1
    assert sources[0].damage_die_size == 8
    assert sources[0].flat_modifier == 3
    assert sources[0].usage_type == "at_will"
    turns = db.query(CharacterCombatTurn).filter(CharacterCombatTurn.monster_stat_block_id == monster.id).all()
    assert turns == []


def test_apply_creates_turn_for_multiattack_combo(db):
    monster = _make_monster(db, actions=[_BITE, _CLAW, _CLAW])
    run(db, apply=True)

    db.expire_all()
    sources = db.query(DamageSource).filter(DamageSource.monster_stat_block_id == monster.id).all()
    assert {s.name for s in sources} == {"Bite", "Claw"}
    turns = db.query(CharacterCombatTurn).filter(CharacterCombatTurn.monster_stat_block_id == monster.id).all()
    assert len(turns) == 1
    turn = turns[0]
    assert turn.turn_type == "standard"
    assert turn.is_primary is False
    claw_source = next(s for s in sources if s.name == "Claw")
    claw_line_item = next(li for li in turn.line_items if li.damage_source_id == claw_source.id)
    assert claw_line_item.quantity == 2


def test_unparseable_actions_are_skipped_not_dropped_as_errors(db):
    monster = _make_monster(db, actions=[_BITE, _GRAPPLE])
    run(db, apply=True)  # must not raise

    db.expire_all()
    sources = db.query(DamageSource).filter(DamageSource.monster_stat_block_id == monster.id).all()
    assert [s.name for s in sources] == ["Bite"]
    refreshed = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster.id).first()
    assert refreshed.origin == "legacy"


def test_monster_with_only_unparseable_actions_gets_no_sources_but_is_marked_legacy(db):
    monster = _make_monster(db, actions=[_GRAPPLE])
    run(db, apply=True)

    db.expire_all()
    assert db.query(DamageSource).filter(DamageSource.monster_stat_block_id == monster.id).count() == 0
    refreshed = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster.id).first()
    assert refreshed.origin == "legacy"


def test_monster_with_no_actions_is_untouched(db):
    monster = _make_monster(db, actions=None)
    run(db, apply=True)

    db.expire_all()
    refreshed = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster.id).first()
    assert refreshed.origin == "manual"


def test_running_twice_creates_no_duplicates(db):
    monster = _make_monster(db, actions=[_BITE, _CLAW, _CLAW])
    run(db, apply=True)
    run(db, apply=True)  # second run should find nothing left (origin now 'legacy')

    db.expire_all()
    sources = db.query(DamageSource).filter(DamageSource.monster_stat_block_id == monster.id).all()
    assert len(sources) == 2
    turns = db.query(CharacterCombatTurn).filter(CharacterCombatTurn.monster_stat_block_id == monster.id).all()
    assert len(turns) == 1
