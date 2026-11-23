import uuid
from decimal import Decimal

import pytest
from sqlalchemy.exc import IntegrityError

from app.models import (
    Campaign,
    CombatDifficultyPreset,
    CombatRoleArchetype,
    EncounterTemplate,
    EncounterTemplateSlot,
    GMProfile,
    MonsterStatBlock,
    SavedEncounter,
    SavedEncounterMonster,
    WarningSettings,
)
from app.monster_factory.services.saved_encounter_service import resolve_saved_encounter_monster


def _make_profile(db) -> GMProfile:
    profile = GMProfile(id=str(uuid.uuid4()), name="Test Profile")
    db.add(profile)
    db.commit()
    return profile


def _make_role(db) -> CombatRoleArchetype:
    role = CombatRoleArchetype(
        id=str(uuid.uuid4()), name="Test Role", action_weight=1.0,
        hp_share_tier="medium", ac_profile="medium", damage_profile="medium",
    )
    db.add(role)
    db.commit()
    return role


def _make_monster(db, role_id: str, **overrides) -> MonsterStatBlock:
    base = dict(
        id=str(uuid.uuid4()), name="Goblin", combat_role_archetype_id=role_id,
        level_tier=1, hp=7, ac=15, attack_bonus=4, save_dc=11,
    )
    base.update(overrides)
    monster = MonsterStatBlock(**base)
    db.add(monster)
    db.commit()
    return monster


def _make_saved_encounter(db, **overrides) -> SavedEncounter:
    base = dict(
        id=str(uuid.uuid4()), name="Test Combat", difficulty="medium", party_size=4,
        party_avg_level=3, party_avg_hp=30.0, party_total_hp=120.0, party_lowest_hp=25,
        party_avg_ac=14.0, party_nova_damage=20.0, party_sustained_damage=10.0,
        expected_rounds=4.0, expected_rounds_min=3.0, expected_rounds_max=5.0,
    )
    base.update(overrides)
    enc = SavedEncounter(**base)
    db.add(enc)
    db.commit()
    return enc


# ---------------------------------------------------------------------------
# CombatDifficultyPreset
# ---------------------------------------------------------------------------


def test_preset_hit_pct_bounds_enforced(db):
    profile = _make_profile(db)
    db.add(CombatDifficultyPreset(
        id=str(uuid.uuid4()), gm_profile_id=profile.id, name="Bad", sort_order=0,
        nova_rounds=Decimal("1.0"), sustained_rounds=Decimal("2.0"), tpk_rounds=Decimal("6.0"),
        target_player_hit_pct=100, target_monster_hit_pct=60,
    ))
    with pytest.raises(IntegrityError):
        db.commit()


def test_preset_rounds_must_be_positive(db):
    profile = _make_profile(db)
    db.add(CombatDifficultyPreset(
        id=str(uuid.uuid4()), gm_profile_id=profile.id, name="Bad", sort_order=0,
        nova_rounds=Decimal("0"), sustained_rounds=Decimal("2.0"), tpk_rounds=Decimal("6.0"),
        target_player_hit_pct=55, target_monster_hit_pct=60,
    ))
    with pytest.raises(IntegrityError):
        db.commit()


def test_preset_valid_row_persists(db):
    profile = _make_profile(db)
    preset = CombatDifficultyPreset(
        id=str(uuid.uuid4()), gm_profile_id=profile.id, name="Medium", sort_order=1,
        nova_rounds=Decimal("1.0"), sustained_rounds=Decimal("2.0"), tpk_rounds=Decimal("6.0"),
        target_player_hit_pct=55, target_monster_hit_pct=60,
    )
    db.add(preset)
    db.commit()
    db.refresh(preset)
    assert preset.id is not None


def test_preset_cascades_on_profile_delete(db):
    profile = _make_profile(db)
    db.add(CombatDifficultyPreset(
        id=str(uuid.uuid4()), gm_profile_id=profile.id, name="Medium", sort_order=1,
        nova_rounds=Decimal("1.0"), sustained_rounds=Decimal("2.0"), tpk_rounds=Decimal("6.0"),
        target_player_hit_pct=55, target_monster_hit_pct=60,
    ))
    db.commit()

    db.delete(profile)
    db.commit()

    assert db.query(CombatDifficultyPreset).count() == 0


# ---------------------------------------------------------------------------
# WarningSettings.budget_tolerance_pct
# ---------------------------------------------------------------------------


def test_warning_settings_budget_tolerance_default(db):
    profile = _make_profile(db)
    warnings = WarningSettings(id=str(uuid.uuid4()), gm_profile_id=profile.id)
    db.add(warnings)
    db.commit()
    db.refresh(warnings)
    assert warnings.budget_tolerance_pct == 10


def test_warning_settings_budget_tolerance_must_be_nonnegative(db):
    profile = _make_profile(db)
    db.add(WarningSettings(id=str(uuid.uuid4()), gm_profile_id=profile.id, budget_tolerance_pct=-1))
    with pytest.raises(IntegrityError):
        db.commit()


# ---------------------------------------------------------------------------
# SavedEncounter: budget/preset/status fields
# ---------------------------------------------------------------------------


def test_saved_encounter_budget_fields_default_to_medium_preset_values(db):
    enc = _make_saved_encounter(db)
    db.refresh(enc)
    assert enc.nova_rounds == Decimal("1.0")
    assert enc.sustained_rounds == Decimal("2.0")
    assert enc.tpk_rounds == Decimal("6.0")
    assert enc.target_player_hit_pct == 55
    assert enc.target_monster_hit_pct == 60
    assert enc.balance_mode == "white_box"
    assert enc.status == "draft"
    assert enc.baseline_ac is None
    assert enc.model_adjustments is None


def test_saved_encounter_status_check_constraint(db):
    with pytest.raises(IntegrityError):
        _make_saved_encounter(db, status="finished")


def test_saved_encounter_balance_mode_check_constraint(db):
    with pytest.raises(IntegrityError):
        _make_saved_encounter(db, balance_mode="narrative")


def test_saved_encounter_hit_pct_bounds(db):
    with pytest.raises(IntegrityError):
        _make_saved_encounter(db, target_player_hit_pct=3)


def test_saved_encounter_links_to_preset_and_campaign(db):
    profile = _make_profile(db)
    preset = CombatDifficultyPreset(
        id=str(uuid.uuid4()), gm_profile_id=profile.id, name="Hard", sort_order=2,
        nova_rounds=Decimal("2.0"), sustained_rounds=Decimal("2.0"), tpk_rounds=Decimal("4.5"),
        target_player_hit_pct=50, target_monster_hit_pct=65,
    )
    campaign = Campaign(id=str(uuid.uuid4()), name="Test Campaign")
    db.add_all([preset, campaign])
    db.commit()

    enc = _make_saved_encounter(db, preset_id=preset.id, campaign_id=campaign.id)
    db.refresh(enc)
    assert enc.preset_id == preset.id
    assert enc.campaign_id == campaign.id


def test_saved_encounter_preset_set_null_on_preset_delete(db):
    profile = _make_profile(db)
    preset = CombatDifficultyPreset(
        id=str(uuid.uuid4()), gm_profile_id=profile.id, name="Hard", sort_order=2,
        nova_rounds=Decimal("2.0"), sustained_rounds=Decimal("2.0"), tpk_rounds=Decimal("4.5"),
        target_player_hit_pct=50, target_monster_hit_pct=65,
    )
    db.add(preset)
    db.commit()

    enc = _make_saved_encounter(db, preset_id=preset.id)
    db.delete(preset)
    db.commit()
    db.refresh(enc)
    assert enc.preset_id is None


# ---------------------------------------------------------------------------
# SavedEncounterMonster: per-combat overrides
# ---------------------------------------------------------------------------


def test_saved_encounter_monster_hp_each_check_constraint(db):
    role = _make_role(db)
    monster = _make_monster(db, role.id)
    enc = _make_saved_encounter(db)
    db.add(SavedEncounterMonster(
        id=str(uuid.uuid4()), saved_encounter_id=enc.id, monster_stat_block_id=monster.id, hp_each=0,
    ))
    with pytest.raises(IntegrityError):
        db.commit()


def test_saved_encounter_monster_overrides_persist(db):
    role = _make_role(db)
    monster = _make_monster(db, role.id)
    enc = _make_saved_encounter(db)
    entry = SavedEncounterMonster(
        id=str(uuid.uuid4()), saved_encounter_id=enc.id, monster_stat_block_id=monster.id,
        hp_each=20, ac_override=18, attack_bonus_override=7, name_override="Boss Goblin",
        damage_override=15.0, hp_locked=True, notes="hand-tuned",
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)

    assert entry.hp_each == 20
    assert entry.ac_override == 18
    assert entry.attack_bonus_override == 7
    assert entry.name_override == "Boss Goblin"
    assert entry.damage_override == 15.0
    assert entry.hp_locked is True
    assert entry.notes == "hand-tuned"


def test_saved_encounter_monster_hp_locked_defaults_false(db):
    role = _make_role(db)
    monster = _make_monster(db, role.id)
    enc = _make_saved_encounter(db)
    entry = SavedEncounterMonster(
        id=str(uuid.uuid4()), saved_encounter_id=enc.id, monster_stat_block_id=monster.id,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    assert entry.hp_locked is False


# ---------------------------------------------------------------------------
# resolve_saved_encounter_monster (service layer)
# ---------------------------------------------------------------------------


def test_resolve_saved_encounter_monster_library_only(db):
    role = _make_role(db)
    monster = _make_monster(db, role.id, name="Goblin", hp=7, ac=15, attack_bonus=4)
    enc = _make_saved_encounter(db)
    entry = SavedEncounterMonster(
        id=str(uuid.uuid4()), saved_encounter_id=enc.id, monster_stat_block_id=monster.id,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)

    resolved = resolve_saved_encounter_monster(entry, db)

    assert resolved.name.value == "Goblin" and resolved.name.provenance == "library"
    assert resolved.hp_each.value == 7 and resolved.hp_each.provenance == "library"
    assert resolved.ac.value == 15 and resolved.ac.provenance == "library"
    assert resolved.attack_bonus.value == 4 and resolved.attack_bonus.provenance == "library"
    # No damage sources/turns defined -> auto mode resolves to 0.0.
    assert resolved.damage_per_round.value == 0.0 and resolved.damage_per_round.provenance == "library"


def test_resolve_saved_encounter_monster_overrides_beat_library(db):
    role = _make_role(db)
    monster = _make_monster(db, role.id, name="Goblin", hp=7, ac=15, attack_bonus=4)
    enc = _make_saved_encounter(db)
    entry = SavedEncounterMonster(
        id=str(uuid.uuid4()), saved_encounter_id=enc.id, monster_stat_block_id=monster.id,
        hp_each=20, damage_override=99.0,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)

    resolved = resolve_saved_encounter_monster(entry, db)

    assert resolved.hp_each.value == 20 and resolved.hp_each.provenance == "override"
    assert resolved.damage_per_round.value == 99.0 and resolved.damage_per_round.provenance == "override"
    assert resolved.ac.provenance == "library"


# ---------------------------------------------------------------------------
# EncounterTemplateSlot: quickstart shares
# ---------------------------------------------------------------------------


def _make_template(db) -> EncounterTemplate:
    template = EncounterTemplate(id=str(uuid.uuid4()), name="Test Template")
    db.add(template)
    db.commit()
    return template


def test_template_slot_hp_share_pct_bounds(db):
    template = _make_template(db)
    role = _make_role(db)
    db.add(EncounterTemplateSlot(
        id=str(uuid.uuid4()), encounter_template_id=template.id, combat_role_archetype_id=role.id,
        hp_share_pct=150,
    ))
    with pytest.raises(IntegrityError):
        db.commit()


def test_template_slot_damage_share_pct_bounds(db):
    template = _make_template(db)
    role = _make_role(db)
    db.add(EncounterTemplateSlot(
        id=str(uuid.uuid4()), encounter_template_id=template.id, combat_role_archetype_id=role.id,
        damage_share_pct=-5,
    ))
    with pytest.raises(IntegrityError):
        db.commit()


def test_template_slot_attacks_per_round_must_be_positive(db):
    template = _make_template(db)
    role = _make_role(db)
    db.add(EncounterTemplateSlot(
        id=str(uuid.uuid4()), encounter_template_id=template.id, combat_role_archetype_id=role.id,
        attacks_per_round=0,
    ))
    with pytest.raises(IntegrityError):
        db.commit()


def test_template_slot_shares_nullable_by_default(db):
    template = _make_template(db)
    role = _make_role(db)
    slot = EncounterTemplateSlot(
        id=str(uuid.uuid4()), encounter_template_id=template.id, combat_role_archetype_id=role.id,
    )
    db.add(slot)
    db.commit()
    db.refresh(slot)
    assert slot.label is None
    assert slot.hp_share_pct is None
    assert slot.damage_share_pct is None
    assert slot.attacks_per_round is None


def test_template_slot_explicit_shares_persist(db):
    template = _make_template(db)
    role = _make_role(db)
    slot = EncounterTemplateSlot(
        id=str(uuid.uuid4()), encounter_template_id=template.id, combat_role_archetype_id=role.id,
        label="Boss", hp_share_pct=40, damage_share_pct=50, attacks_per_round=3,
    )
    db.add(slot)
    db.commit()
    db.refresh(slot)
    assert slot.label == "Boss"
    assert slot.hp_share_pct == 40
    assert slot.damage_share_pct == 50
    assert slot.attacks_per_round == 3


# ---------------------------------------------------------------------------
# Default difficulty presets seeded for a newly created GM profile
# ---------------------------------------------------------------------------


def test_new_profile_is_seeded_with_four_default_presets(db):
    from app.routers.monster_factory import _attach_difficulty_presets

    profile = _make_profile(db)
    _attach_difficulty_presets(db, profile.id)
    db.commit()

    presets = (
        db.query(CombatDifficultyPreset)
        .filter(CombatDifficultyPreset.gm_profile_id == profile.id)
        .order_by(CombatDifficultyPreset.sort_order)
        .all()
    )
    assert [p.name for p in presets] == ["Easy", "Medium", "Hard", "Lethal"]
    assert presets[1].nova_rounds == Decimal("1.0")
    assert presets[1].sustained_rounds == Decimal("2.0")
    assert presets[1].tpk_rounds == Decimal("6.0")
    assert presets[1].target_player_hit_pct == 55
    assert presets[1].target_monster_hit_pct == 60
