import pytest

from app.monster_factory.calculators.ability_assignment import AbilityFlavorInput
from app.monster_factory.calculators.budget import PartySnapshot
from app.monster_factory.calculators.monster_stats import GmSettingsInput
from app.monster_factory.calculators.quickstart import (
    PresetInput,
    SlotOverride,
    TemplateInput,
    TemplateSlotInput,
    build_quickstart_draft,
)
from app.rule_systems.loader import get_default_rule_system

RULE_SYSTEM = get_default_rule_system()

CAMPAIGN_PARTY = PartySnapshot(
    party_size=4, total_hp=163, lowest_hp=33, avg_ac=15, avg_attack_bonus=6,
    party_nova=106.5, party_sustained=48,
)
LETHAL_PRESET = PresetInput(
    nova_rounds=2.0, sustained_rounds=3.0, tpk_rounds=3.0,
    target_player_hit_pct=45, target_monster_hit_pct=70,
)


def _gm_settings(**overrides) -> GmSettingsInput:
    from app.monster_factory_schemas import (
        ActionEconomySettingsIn,
        LethalitySettingsIn,
        MinionSettingsIn,
        WarningSettingsIn,
    )
    return GmSettingsInput(
        lethality=LethalitySettingsIn(**overrides.get("lethality", {})),
        action_economy=ActionEconomySettingsIn(),
        minion=MinionSettingsIn(**overrides.get("minion", {})),
        warnings=WarningSettingsIn(**overrides.get("warnings", {})),
    )


def _boss_fight_template() -> TemplateInput:
    return TemplateInput(
        name="Boss Fight",
        slots=[
            TemplateSlotInput(
                slot_id="boss", combat_role_id="role-boss", combat_role_name="Boss",
                hp_share_tier="very_high", damage_profile="high",
                is_minion=False, default_attack_count=1, count=1,
            ),
            TemplateSlotInput(
                slot_id="minion", combat_role_id="role-minion", combat_role_name="Minion",
                hp_share_tier="very_low", damage_profile="low",
                is_minion=True, default_attack_count=1, count=3,
            ),
        ],
    )


def test_boss_fight_shares_sum_to_100_and_boss_gets_largest_share():
    draft = build_quickstart_draft(
        _boss_fight_template(), LETHAL_PRESET, CAMPAIGN_PARTY, {}, _gm_settings(), [], RULE_SYSTEM,
    )
    assert draft.hp_share_total_pct == pytest.approx(100.0)
    assert draft.damage_share_total_pct == pytest.approx(100.0)

    boss = next(s for s in draft.slots if s.slot_id == "boss")
    minion = next(s for s in draft.slots if s.slot_id == "minion")
    assert boss.hp_share_pct > minion.hp_share_pct

    total_monster_count = boss.count + minion.count
    assert abs(draft.achieved_total_hp - draft.hp_budget) <= total_monster_count


def test_explicit_share_overrides_role_weight_fallback():
    without_override = build_quickstart_draft(
        _boss_fight_template(), LETHAL_PRESET, CAMPAIGN_PARTY, {}, _gm_settings(), [], RULE_SYSTEM,
    )
    boss_default_share = next(s for s in without_override.slots if s.slot_id == "boss").hp_share_pct

    overrides = {"boss": SlotOverride(hp_share_pct=10.0)}
    with_override = build_quickstart_draft(
        _boss_fight_template(), LETHAL_PRESET, CAMPAIGN_PARTY, overrides, _gm_settings(), [], RULE_SYSTEM,
    )
    boss_overridden_share = next(s for s in with_override.slots if s.slot_id == "boss").hp_share_pct

    assert boss_overridden_share != pytest.approx(boss_default_share)
    assert with_override.hp_share_total_pct == pytest.approx(100.0)


def test_minion_one_hit_kill_sets_hp_each_to_one():
    draft = build_quickstart_draft(
        _boss_fight_template(), LETHAL_PRESET, CAMPAIGN_PARTY, {},
        _gm_settings(minion={"minion_one_hit_kill": True}), [], RULE_SYSTEM,
    )
    minion = next(s for s in draft.slots if s.slot_id == "minion")
    boss = next(s for s in draft.slots if s.slot_id == "boss")
    assert minion.hp_each == 1
    assert boss.hp_each != 1


def test_dice_rounding_delta_is_reported():
    draft = build_quickstart_draft(
        _boss_fight_template(), LETHAL_PRESET, CAMPAIGN_PARTY, {}, _gm_settings(), [], RULE_SYSTEM,
    )
    # Dice rounding means the achieved total will not exactly equal the budget,
    # but both values are present so the delta is visible to the caller.
    assert draft.achieved_total_damage_per_round != draft.damage_budget_per_round
    assert draft.achieved_total_damage_per_round == pytest.approx(draft.damage_budget_per_round, abs=5.0)


def test_one_shot_warning_triggers_without_altering_values():
    # A single slot taking the entire damage budget with only 1 attack makes
    # a very high per-attack average relative to the party's lowest HP (33).
    template = TemplateInput(
        name="Single Monster",
        slots=[
            TemplateSlotInput(
                slot_id="boss", combat_role_id="role-boss", combat_role_name="Boss",
                hp_share_tier="medium", damage_profile="medium",
                is_minion=False, default_attack_count=1, count=1,
                hp_share_pct=100.0, damage_share_pct=100.0, attacks_per_round=1,
            ),
        ],
    )
    draft = build_quickstart_draft(template, LETHAL_PRESET, CAMPAIGN_PARTY, {}, _gm_settings(), [], RULE_SYSTEM)
    boss = draft.slots[0]

    assert any("one-shot risk" in w for w in draft.warnings)
    # Values are unaffected by the warning -- it is informational only.
    assert boss.damage_per_round_each == pytest.approx(draft.damage_budget_per_round)


def test_unknown_avg_attack_bonus_leaves_ac_unset_and_flags_it():
    unknown_party = CAMPAIGN_PARTY.model_copy(update={"avg_attack_bonus": None})
    draft = build_quickstart_draft(
        _boss_fight_template(), LETHAL_PRESET, unknown_party, {}, _gm_settings(), [], RULE_SYSTEM,
    )
    assert all(s.suggested_ac is None for s in draft.slots)
    assert any("AC suggestion left unset" in w for w in draft.warnings)
    # Attack bonus suggestion is always derivable from party AC, which is never optional.
    assert all(s.suggested_attack_bonus is not None for s in draft.slots)


def test_flavor_name_prefers_role_and_creature_match_then_role_only_then_strike():
    role_and_creature_flavor = AbilityFlavorInput(
        id="f1", name="Claw Rake", damage_type="slashing", role_ids=["role-boss"], creature_ids=["creature-x"],
    )
    role_only_flavor = AbilityFlavorInput(
        id="f2", name="Smash", damage_type="bludgeoning", role_ids=["role-boss"], creature_ids=["creature-y"],
    )
    template = TemplateInput(
        name="Flavor Test",
        slots=[
            TemplateSlotInput(
                slot_id="boss", combat_role_id="role-boss", combat_role_name="Boss",
                hp_share_tier="medium", damage_profile="medium",
                is_minion=False, default_attack_count=1, count=1,
                creature_archetype_id="creature-x",
            ),
        ],
    )

    # Both flavors present, creature matches the first -> role+creature tier wins.
    draft_both = build_quickstart_draft(
        template, LETHAL_PRESET, CAMPAIGN_PARTY, {}, _gm_settings(),
        [role_and_creature_flavor, role_only_flavor], RULE_SYSTEM,
    )
    assert draft_both.slots[0].damage_source.name == "Claw Rake"

    # Only a role-only flavor present -> role-only tier wins.
    draft_role_only = build_quickstart_draft(
        template, LETHAL_PRESET, CAMPAIGN_PARTY, {}, _gm_settings(), [role_only_flavor], RULE_SYSTEM,
    )
    assert draft_role_only.slots[0].damage_source.name == "Smash"

    # No flavors available at all -> literal "Strike".
    draft_no_flavors = build_quickstart_draft(template, LETHAL_PRESET, CAMPAIGN_PARTY, {}, _gm_settings(), [], RULE_SYSTEM)
    assert draft_no_flavors.slots[0].damage_source.name == "Strike"
