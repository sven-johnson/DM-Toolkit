"""Pure calculator for the combat budget (Combat Planner rework Task 2.2).

No DB access here. See docs/COMBAT_PLANNER_REWORK.md "Core Formulas" for the
authoritative formulas this module implements.

Hit chance never changes the HP budget or damage budget (Core Formulas rule),
so ModelAdjustments.monster_hit_multiplier is accepted here but only consumed
by expected_values_with_hit_chance, never by compute_budget/compute_tally.
"""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

BudgetBand = Literal["under", "on target", "over"]


# ── Inputs ────────────────────────────────────────────────────────────────────

class PartySnapshot(BaseModel):
    party_size: int
    total_hp: float
    lowest_hp: float
    avg_ac: float
    avg_attack_bonus: float | None = None
    party_nova: float
    party_sustained: float


class BudgetSettings(BaseModel):
    nova_rounds: float
    sustained_rounds: float
    tpk_rounds: float
    target_player_hit_pct: float
    target_monster_hit_pct: float
    tolerance_pct: float = 10.0


class AllocationEntry(BaseModel):
    entry_id: str
    count: int
    hp_each: int
    hp_locked: bool = False
    damage_per_round_each: float


class PerEntryAdjustment(BaseModel):
    damage_multiplier: float = 1.0
    expected_uptime: float = 1.0


class ModelAdjustments(BaseModel):
    party_damage_multiplier: float = 1.0
    monster_damage_multiplier: float = 1.0
    # Consumed only by expected_values_with_hit_chance -- hit chance never
    # changes the HP budget or damage budget (Core Formulas rule).
    monster_hit_multiplier: float = 1.0
    per_entry: dict[str, PerEntryAdjustment] = Field(default_factory=dict)


_NEUTRAL_ADJUSTMENTS = ModelAdjustments()


# ── Outputs ───────────────────────────────────────────────────────────────────

class BudgetAmounts(BaseModel):
    hp_budget: float
    damage_budget_per_round: float


class BudgetResult(BaseModel):
    raw: BudgetAmounts
    adjusted: BudgetAmounts


class PerEntryTally(BaseModel):
    group_hp: float
    hp_share_pct: float | None
    group_damage: float
    damage_per_hp: float | None


class BudgetTally(BaseModel):
    allocated_hp: float
    hp_pct_of_budget: float | None
    hp_band: BudgetBand | None
    monster_damage_per_round: float
    damage_pct_of_budget: float | None
    damage_band: BudgetBand | None
    rounds_to_tpk_current: float | None
    rounds_to_clear_current: float | None
    weakest_pc_clock: float | None
    per_entry: dict[str, PerEntryTally]


class TallyResult(BaseModel):
    raw: BudgetTally
    adjusted: BudgetTally


class ExpectedValues(BaseModel):
    expected_damage_per_round: float
    expected_rounds_to_tpk: float | None


# ── Helpers ───────────────────────────────────────────────────────────────────

def _safe_div(numerator: float, denominator: float) -> float | None:
    if denominator == 0:
        return None
    return numerator / denominator


def _band(pct: float | None, tolerance_pct: float) -> BudgetBand | None:
    if pct is None:
        return None
    if pct < 100 - tolerance_pct:
        return "under"
    if pct > 100 + tolerance_pct:
        return "over"
    return "on target"


def _entry_multiplier(entry: AllocationEntry, adjustments: ModelAdjustments | None) -> float:
    if adjustments is None:
        return 1.0
    per_entry = adjustments.per_entry.get(entry.entry_id, PerEntryAdjustment())
    return adjustments.monster_damage_multiplier * per_entry.damage_multiplier * per_entry.expected_uptime


def _monster_damage_per_round(entries: list[AllocationEntry], adjustments: ModelAdjustments | None) -> float:
    return sum(entry.count * entry.damage_per_round_each * _entry_multiplier(entry, adjustments) for entry in entries)


# ── Budget ────────────────────────────────────────────────────────────────────

def compute_budget(
    party: PartySnapshot,
    settings: BudgetSettings,
    adjustments: ModelAdjustments | None = None,
) -> BudgetResult:
    adj = adjustments or _NEUTRAL_ADJUSTMENTS

    raw_hp_budget = settings.nova_rounds * party.party_nova + settings.sustained_rounds * party.party_sustained
    adjusted_hp_budget = raw_hp_budget * adj.party_damage_multiplier

    # damage_budget_per_round is a TPK target derived from party HP, not from
    # party or monster output, so it never varies with adjustments.
    damage_budget_per_round = party.total_hp / settings.tpk_rounds

    return BudgetResult(
        raw=BudgetAmounts(hp_budget=raw_hp_budget, damage_budget_per_round=damage_budget_per_round),
        adjusted=BudgetAmounts(hp_budget=adjusted_hp_budget, damage_budget_per_round=damage_budget_per_round),
    )


def rounds_to_clear(hp: float, nova_rounds: float, party_nova: float, party_sustained: float) -> float | None:
    if hp <= 0:
        return 0.0
    nova_capacity = nova_rounds * party_nova
    if hp <= nova_capacity:
        return _safe_div(hp, party_nova)
    remaining = hp - nova_capacity
    sustained_rounds = _safe_div(remaining, party_sustained)
    if sustained_rounds is None:
        return None
    return nova_rounds + sustained_rounds


def _build_tally(
    party: PartySnapshot,
    settings: BudgetSettings,
    entries: list[AllocationEntry],
    hp_budget: float,
    damage_budget_per_round: float,
    party_damage_multiplier: float,
    monster_adjustments: ModelAdjustments | None,
) -> BudgetTally:
    allocated_hp = sum(entry.count * entry.hp_each for entry in entries)
    hp_pct = _safe_div(allocated_hp, hp_budget)
    hp_pct_of_budget = hp_pct * 100 if hp_pct is not None else None
    hp_band = _band(hp_pct_of_budget, settings.tolerance_pct)

    monster_damage_per_round = _monster_damage_per_round(entries, monster_adjustments)
    damage_pct = _safe_div(monster_damage_per_round, damage_budget_per_round)
    damage_pct_of_budget = damage_pct * 100 if damage_pct is not None else None
    damage_band = _band(damage_pct_of_budget, settings.tolerance_pct)

    rounds_to_tpk_current = _safe_div(party.total_hp, monster_damage_per_round)
    weakest_pc_clock = _safe_div(party.lowest_hp, monster_damage_per_round)
    rounds_to_clear_current = rounds_to_clear(
        allocated_hp,
        settings.nova_rounds,
        party.party_nova * party_damage_multiplier,
        party.party_sustained * party_damage_multiplier,
    )

    per_entry: dict[str, PerEntryTally] = {}
    for entry in entries:
        group_hp = entry.count * entry.hp_each
        group_damage = entry.count * entry.damage_per_round_each * _entry_multiplier(entry, monster_adjustments)
        hp_share = _safe_div(group_hp, hp_budget)
        per_entry[entry.entry_id] = PerEntryTally(
            group_hp=group_hp,
            hp_share_pct=hp_share * 100 if hp_share is not None else None,
            group_damage=group_damage,
            damage_per_hp=_safe_div(group_damage, group_hp),
        )

    return BudgetTally(
        allocated_hp=allocated_hp,
        hp_pct_of_budget=hp_pct_of_budget,
        hp_band=hp_band,
        monster_damage_per_round=monster_damage_per_round,
        damage_pct_of_budget=damage_pct_of_budget,
        damage_band=damage_band,
        rounds_to_tpk_current=rounds_to_tpk_current,
        rounds_to_clear_current=rounds_to_clear_current,
        weakest_pc_clock=weakest_pc_clock,
        per_entry=per_entry,
    )


def compute_tally(
    party: PartySnapshot,
    settings: BudgetSettings,
    entries: list[AllocationEntry],
    adjustments: ModelAdjustments | None = None,
) -> TallyResult:
    adj = adjustments or _NEUTRAL_ADJUSTMENTS
    budget = compute_budget(party, settings, adjustments)

    raw_tally = _build_tally(
        party, settings, entries,
        hp_budget=budget.raw.hp_budget,
        damage_budget_per_round=budget.raw.damage_budget_per_round,
        party_damage_multiplier=1.0,
        monster_adjustments=None,
    )
    adjusted_tally = _build_tally(
        party, settings, entries,
        hp_budget=budget.adjusted.hp_budget,
        damage_budget_per_round=budget.adjusted.damage_budget_per_round,
        party_damage_multiplier=adj.party_damage_multiplier,
        monster_adjustments=adj,
    )
    return TallyResult(raw=raw_tally, adjusted=adjusted_tally)


# ── Allocation helpers ────────────────────────────────────────────────────────

def share_to_hp_each(share_pct: float, count: int, hp_budget: float) -> int:
    if count == 0:
        return 0
    return round(share_pct / 100 * hp_budget / count)


def hp_each_to_share(hp_each: int, count: int, hp_budget: float) -> float:
    share = _safe_div(count * hp_each, hp_budget)
    return share * 100 if share is not None else 0.0


def distribute_remainder(
    entries: list[AllocationEntry],
    hp_budget: float,
    mode: Literal["proportional", "equal"] = "proportional",
) -> tuple[list[AllocationEntry], float]:
    allocated_hp = sum(entry.count * entry.hp_each for entry in entries)
    remainder = hp_budget - allocated_hp

    unlocked = [entry for entry in entries if not entry.hp_locked]
    if not unlocked:
        return [entry.model_copy() for entry in entries], remainder

    if mode == "equal":
        weights = [1.0 for _ in unlocked]
    else:
        weights = [float(entry.count * entry.hp_each) for entry in unlocked]
        if all(weight == 0 for weight in weights):
            weights = [1.0 for _ in unlocked]
    total_weight = sum(weights)

    distributed = 0.0
    updated_by_id: dict[str, AllocationEntry] = {}
    for entry, weight in zip(unlocked, weights):
        share = remainder * (weight / total_weight)
        delta_hp_each = round(share / entry.count)
        new_hp_each = max(1, entry.hp_each + delta_hp_each)
        distributed += (new_hp_each - entry.hp_each) * entry.count
        updated_by_id[entry.entry_id] = entry.model_copy(update={"hp_each": new_hp_each})

    residual = remainder - distributed
    updated_entries = [updated_by_id.get(entry.entry_id, entry.model_copy()) for entry in entries]
    return updated_entries, residual


# ── Explainer-panel helper ────────────────────────────────────────────────────

def expected_values_with_hit_chance(
    monster_damage_per_round: float,
    monster_hit_chance: float,
    party_total_hp: float,
) -> ExpectedValues:
    expected_damage_per_round = monster_damage_per_round * monster_hit_chance
    return ExpectedValues(
        expected_damage_per_round=expected_damage_per_round,
        expected_rounds_to_tpk=_safe_div(party_total_hp, expected_damage_per_round),
    )
