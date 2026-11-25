"""Pure calculator for the quickstart suggestion engine (Combat Planner rework
Task 2.3). Replaces the old auto-generator's "fully computed encounter" model
with a draft starting point the GM edits and then saves through the normal
create endpoint.

No DB access here. The caller (future service layer, Task 3.3) loads ORM rows
(encounter template + slots, preset, AbilityFlavor library) and converts them
into these Pydantic inputs, same as encounter_orchestrator.py already does for
the old generator.

rule_system and available_flavors are not part of the prompt's literal 5-arg
signature, but the calculator must stay DB-free and cannot otherwise look up
hit-chance math or flavor names -- added as explicit parameters instead.
"""
from __future__ import annotations

from pydantic import BaseModel, Field

from ...rule_systems.base import AbstractRuleSystem
from .ability_assignment import AbilityFlavorInput
from .budget import BudgetSettings, PartySnapshot, compute_budget
from .damage_sources import format_dice_notation, source_average
from .monster_stats import _HP_SHARE, GmSettingsInput, float_to_dice_notation

# damage_profile has no numeric mapping anywhere else in the codebase
# (monster_stats.py marks it "unused in current formulas"). Reuse the same
# tier scale as _HP_SHARE for symmetry -- there's no existing precedent to
# match instead.
_DAMAGE_PROFILE_WEIGHT: dict[str, float] = dict(_HP_SHARE)

_FALLBACK_SOURCE_NAME = "Strike"


# ── Inputs ────────────────────────────────────────────────────────────────────

class PresetInput(BaseModel):
    nova_rounds: float
    sustained_rounds: float
    tpk_rounds: float
    target_player_hit_pct: float
    target_monster_hit_pct: float


class TemplateSlotInput(BaseModel):
    slot_id: str
    label: str | None = None
    combat_role_id: str
    combat_role_name: str
    hp_share_tier: str
    damage_profile: str
    is_minion: bool
    default_attack_count: int
    count: int = Field(1, ge=1)
    hp_share_pct: float | None = None
    damage_share_pct: float | None = None
    attacks_per_round: int | None = None
    creature_archetype_id: str | None = None


class TemplateInput(BaseModel):
    name: str
    slots: list[TemplateSlotInput]


class SlotOverride(BaseModel):
    count: int | None = None
    hp_share_pct: float | None = None
    damage_share_pct: float | None = None
    attacks_per_round: int | None = None
    creature_archetype_id: str | None = None


# ── Output ────────────────────────────────────────────────────────────────────

class DraftDamageSource(BaseModel):
    name: str
    damage_dice_count: int
    damage_die_size: int
    flat_modifier: int
    dice_notation: str
    quantity: int
    per_attack_average: float


class DraftMonsterSlot(BaseModel):
    slot_id: str
    label: str
    combat_role_name: str
    count: int
    hp_each: int
    hp_share_pct: float
    damage_per_round_each: float
    damage_share_pct: float
    damage_source: DraftDamageSource
    suggested_ac: int | None
    suggested_attack_bonus: int


class DraftPlannedCombat(BaseModel):
    template_name: str
    hp_budget: float
    damage_budget_per_round: float
    achieved_total_hp: float
    achieved_total_damage_per_round: float
    hp_share_total_pct: float
    damage_share_total_pct: float
    slots: list[DraftMonsterSlot]
    warnings: list[str]


# ── Helpers ───────────────────────────────────────────────────────────────────

def _pick_flavor_name(
    combat_role_id: str,
    creature_archetype_id: str | None,
    available_flavors: list[AbilityFlavorInput],
) -> str:
    """Priority: role+creature match, then role-only match, then "Strike".

    Deliberately simpler than ability_assignment._select_flavors (which picks
    several varied flavors per monster and falls back by role category) --
    this draft needs exactly one name, and the spec's fallback is literally
    "Strike", not a category-based fallback.
    """
    if creature_archetype_id is not None:
        both = [
            f for f in available_flavors
            if combat_role_id in f.role_ids and creature_archetype_id in f.creature_ids
        ]
        if both:
            return both[0].name
    role_only = [f for f in available_flavors if combat_role_id in f.role_ids]
    if role_only:
        return role_only[0].name
    return _FALLBACK_SOURCE_NAME


def _resolve_slot_shares(
    slots: list[TemplateSlotInput],
    overrides: dict[str, SlotOverride],
) -> tuple[list[float], list[float], list[int]]:
    """Return (hp_shares, damage_shares, counts), each normalized to sum to 100."""
    counts: list[int] = []
    raw_hp: list[float] = []
    raw_damage: list[float] = []

    for slot in slots:
        override = overrides.get(slot.slot_id)
        count = override.count if override and override.count is not None else slot.count
        counts.append(count)

        hp_share = override.hp_share_pct if override and override.hp_share_pct is not None else slot.hp_share_pct
        if hp_share is None:
            hp_share = count * _HP_SHARE.get(slot.hp_share_tier, 1.0)
        raw_hp.append(hp_share)

        damage_share = (
            override.damage_share_pct if override and override.damage_share_pct is not None else slot.damage_share_pct
        )
        if damage_share is None:
            damage_share = count * _DAMAGE_PROFILE_WEIGHT.get(slot.damage_profile, 1.0)
        raw_damage.append(damage_share)

    hp_total = sum(raw_hp) or 1.0
    damage_total = sum(raw_damage) or 1.0
    hp_shares = [v / hp_total * 100 for v in raw_hp]
    damage_shares = [v / damage_total * 100 for v in raw_damage]
    return hp_shares, damage_shares, counts


# ── Public API ────────────────────────────────────────────────────────────────

def build_quickstart_draft(
    template: TemplateInput,
    preset: PresetInput,
    party: PartySnapshot,
    slot_overrides: dict[str, SlotOverride],
    gm_settings: GmSettingsInput,
    available_flavors: list[AbilityFlavorInput],
    rule_system: AbstractRuleSystem,
) -> DraftPlannedCombat:
    settings = BudgetSettings(
        nova_rounds=preset.nova_rounds,
        sustained_rounds=preset.sustained_rounds,
        tpk_rounds=preset.tpk_rounds,
        target_player_hit_pct=preset.target_player_hit_pct,
        target_monster_hit_pct=preset.target_monster_hit_pct,
        tolerance_pct=gm_settings.warnings.budget_tolerance_pct,
    )
    budget = compute_budget(party, settings)
    hp_budget = budget.raw.hp_budget
    damage_budget_per_round = budget.raw.damage_budget_per_round

    hp_shares, damage_shares, counts = _resolve_slot_shares(template.slots, slot_overrides)

    suggested_ac = (
        rule_system.suggest_defense_for_hit_chance(party.avg_attack_bonus, preset.target_player_hit_pct / 100)
        if party.avg_attack_bonus is not None
        else None
    )
    suggested_attack_bonus = rule_system.suggest_attack_bonus_for_hit_chance(
        party.avg_ac, preset.target_monster_hit_pct / 100
    )

    warnings: list[str] = []
    if suggested_ac is None:
        warnings.append("Party average attack bonus is unknown; AC suggestion left unset.")

    one_shot_threshold = gm_settings.lethality.one_shot_prevention_threshold

    draft_slots: list[DraftMonsterSlot] = []
    achieved_total_hp = 0.0
    achieved_total_damage = 0.0

    for slot, hp_share, damage_share, count in zip(template.slots, hp_shares, damage_shares, counts):
        override = slot_overrides.get(slot.slot_id)

        hp_each = round(hp_budget * hp_share / 100 / count)
        if slot.is_minion and gm_settings.minion.minion_one_hit_kill:
            hp_each = 1

        damage_per_round_each = damage_budget_per_round * damage_share / 100 / count
        attacks = (
            override.attacks_per_round if override and override.attacks_per_round is not None
            else slot.attacks_per_round if slot.attacks_per_round is not None
            else slot.default_attack_count
        )
        attacks = max(1, attacks)
        per_attack_average = damage_per_round_each / attacks

        dice_str, flat_modifier = float_to_dice_notation(per_attack_average)
        dice_count_str, die_size_str = dice_str.split("d")
        dice_count, die_size = int(dice_count_str), int(die_size_str)
        actual_average = source_average(dice_count, die_size, flat_modifier, None)
        dice_notation = format_dice_notation(dice_count, die_size, flat_modifier)

        creature_archetype_id = (
            override.creature_archetype_id if override and override.creature_archetype_id is not None
            else slot.creature_archetype_id
        )
        flavor_name = _pick_flavor_name(slot.combat_role_id, creature_archetype_id, available_flavors)

        if actual_average > one_shot_threshold * party.lowest_hp:
            warnings.append(
                f"{slot.label or slot.combat_role_name}: single-source average "
                f"{actual_average:.1f} exceeds {one_shot_threshold:.0%} of the party's lowest HP "
                f"({party.lowest_hp:.0f}) -- one-shot risk."
            )

        draft_slots.append(DraftMonsterSlot(
            slot_id=slot.slot_id,
            label=slot.label or slot.combat_role_name,
            combat_role_name=slot.combat_role_name,
            count=count,
            hp_each=hp_each,
            hp_share_pct=hp_share,
            damage_per_round_each=damage_per_round_each,
            damage_share_pct=damage_share,
            damage_source=DraftDamageSource(
                name=flavor_name,
                damage_dice_count=dice_count,
                damage_die_size=die_size,
                flat_modifier=flat_modifier,
                dice_notation=dice_notation,
                quantity=attacks,
                per_attack_average=actual_average,
            ),
            suggested_ac=suggested_ac,
            suggested_attack_bonus=suggested_attack_bonus,
        ))

        achieved_total_hp += hp_each * count
        achieved_total_damage += actual_average * attacks * count

    return DraftPlannedCombat(
        template_name=template.name,
        hp_budget=hp_budget,
        damage_budget_per_round=damage_budget_per_round,
        achieved_total_hp=achieved_total_hp,
        achieved_total_damage_per_round=achieved_total_damage,
        hp_share_total_pct=sum(hp_shares),
        damage_share_total_pct=sum(damage_shares),
        slots=draft_slots,
        warnings=warnings,
    )
