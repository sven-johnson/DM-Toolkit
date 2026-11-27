from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field

from .monster_factory.calculators.budget import TallyResult
from .monster_factory.calculators.kill_order import KillOrderRoundResult
from .monster_factory.calculators.resolve_monster import ResolvedMonster
from .monster_factory.services.character_combat_service import CharacterTurnSummary
from .schemas import DamageSourceRead


# ── Lethality ─────────────────────────────────────────────────────────────────

class LethalitySettingsIn(BaseModel):
    threat_turns_trivial: float = Field(6.0, gt=0)
    threat_turns_easy: float = Field(5.0, gt=0)
    threat_turns_medium: float = Field(3.5, gt=0)
    threat_turns_hard: float = Field(2.25, gt=0)
    threat_turns_deadly: float = Field(1.5, gt=0)
    damage_smoothing: float = Field(0.85, gt=0)
    hp_smoothing: float = Field(1.10, gt=0)
    one_shot_prevention_threshold: float = Field(0.60, ge=0.0, le=1.0)
    boss_nova_multiplier: float = Field(1.5, gt=0)
    allow_player_death: bool = False


class LethalitySettingsOut(LethalitySettingsIn):
    model_config = ConfigDict(from_attributes=True)


# ── Combat Duration ───────────────────────────────────────────────────────────

class CombatDurationSettingsIn(BaseModel):
    target_rounds_trivial: float = Field(1.5, gt=0)
    target_rounds_easy: float = Field(2.5, gt=0)
    target_rounds_medium: float = Field(3.5, gt=0)
    target_rounds_hard: float = Field(5.0, gt=0)
    target_rounds_deadly: float = Field(6.0, gt=0)
    round_variance_tolerance: float = Field(1.0, ge=0)


class CombatDurationSettingsOut(CombatDurationSettingsIn):
    model_config = ConfigDict(from_attributes=True)


# ── Action Economy ────────────────────────────────────────────────────────────

class ActionEconomySettingsIn(BaseModel):
    multiplier_trivial: float = Field(0.6, gt=0)
    multiplier_easy: float = Field(0.8, gt=0)
    multiplier_medium: float = Field(1.0, gt=0)
    multiplier_hard: float = Field(1.2, gt=0)
    multiplier_deadly: float = Field(1.4, gt=0)
    bonus_action_estimate: float = Field(0.5, ge=0.0, le=1.0)
    legendary_action_override: int | None = Field(None, ge=0)
    lair_actions_enabled: bool = True


class ActionEconomySettingsOut(ActionEconomySettingsIn):
    model_config = ConfigDict(from_attributes=True)


# ── Hit Rate ──────────────────────────────────────────────────────────────────

class HitRateSettingsIn(BaseModel):
    monster_hit_rate_trivial: float = Field(0.40, ge=0.0, le=1.0)
    monster_hit_rate_easy: float = Field(0.50, ge=0.0, le=1.0)
    monster_hit_rate_medium: float = Field(0.60, ge=0.0, le=1.0)
    monster_hit_rate_hard: float = Field(0.65, ge=0.0, le=1.0)
    monster_hit_rate_deadly: float = Field(0.70, ge=0.0, le=1.0)
    player_hit_rate_trivial: float = Field(0.75, ge=0.0, le=1.0)
    player_hit_rate_easy: float = Field(0.65, ge=0.0, le=1.0)
    player_hit_rate_medium: float = Field(0.55, ge=0.0, le=1.0)
    player_hit_rate_hard: float = Field(0.50, ge=0.0, le=1.0)
    player_hit_rate_deadly: float = Field(0.45, ge=0.0, le=1.0)


class HitRateSettingsOut(HitRateSettingsIn):
    model_config = ConfigDict(from_attributes=True)


# ── Saving Throw ──────────────────────────────────────────────────────────────

class SavingThrowSettingsIn(BaseModel):
    save_dc_base: int = Field(8, ge=0)
    save_dc_proficiency_scaling: bool = True
    save_dc_difficulty_bonus: int = Field(1, ge=0)


class SavingThrowSettingsOut(SavingThrowSettingsIn):
    model_config = ConfigDict(from_attributes=True)


# ── Minion ────────────────────────────────────────────────────────────────────

class MinionSettingsIn(BaseModel):
    minion_one_hit_kill: bool = False
    minion_hp_fraction: float = Field(0.25, ge=0.0, le=1.0)
    minion_damage_fraction: float = Field(0.40, ge=0.0, le=1.0)


class MinionSettingsOut(MinionSettingsIn):
    model_config = ConfigDict(from_attributes=True)


# ── Warnings ──────────────────────────────────────────────────────────────────

class WarningSettingsIn(BaseModel):
    warn_nova_threshold: bool = True
    warn_one_shot_risk: bool = True
    warn_action_economy_imbalance: bool = True
    warn_round_duration_deviation: bool = True
    show_math: bool = False
    budget_tolerance_pct: int = Field(10, ge=0)


class WarningSettingsOut(WarningSettingsIn):
    model_config = ConfigDict(from_attributes=True)


# ── Combat Difficulty Preset ──────────────────────────────────────────────────

class CombatDifficultyPresetIn(BaseModel):
    name: str
    sort_order: int = 0
    nova_rounds: Decimal = Field(gt=0)
    sustained_rounds: Decimal = Field(gt=0)
    tpk_rounds: Decimal = Field(gt=0)
    target_player_hit_pct: int = Field(ge=5, le=95)
    target_monster_hit_pct: int = Field(ge=5, le=95)


class CombatDifficultyPresetOut(CombatDifficultyPresetIn):
    model_config = ConfigDict(from_attributes=True)
    id: str
    gm_profile_id: str
    created_at: datetime
    updated_at: datetime


# ── GM Profile ────────────────────────────────────────────────────────────────

class GMProfileCreate(BaseModel):
    name: str
    is_default: bool = False
    lethality: LethalitySettingsIn = Field(default_factory=LethalitySettingsIn)
    combat_duration: CombatDurationSettingsIn = Field(default_factory=CombatDurationSettingsIn)
    action_economy: ActionEconomySettingsIn = Field(default_factory=ActionEconomySettingsIn)
    hit_rate: HitRateSettingsIn = Field(default_factory=HitRateSettingsIn)
    saving_throw: SavingThrowSettingsIn = Field(default_factory=SavingThrowSettingsIn)
    minion: MinionSettingsIn = Field(default_factory=MinionSettingsIn)
    warnings: WarningSettingsIn = Field(default_factory=WarningSettingsIn)


class GMProfileUpdate(BaseModel):
    """Full replacement of a profile's name and all settings. is_default is managed via set-default."""
    name: str
    lethality: LethalitySettingsIn
    combat_duration: CombatDurationSettingsIn
    action_economy: ActionEconomySettingsIn
    hit_rate: HitRateSettingsIn
    saving_throw: SavingThrowSettingsIn
    minion: MinionSettingsIn
    warnings: WarningSettingsIn


class GMProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    is_default: bool
    created_at: datetime
    updated_at: datetime
    lethality: LethalitySettingsOut
    combat_duration: CombatDurationSettingsOut
    action_economy: ActionEconomySettingsOut
    hit_rate: HitRateSettingsOut
    saving_throw: SavingThrowSettingsOut
    minion: MinionSettingsOut
    warnings: WarningSettingsOut
    difficulty_presets: list[CombatDifficultyPresetOut] = []


# ── Presets ───────────────────────────────────────────────────────────────────

class PresetOut(BaseModel):
    name: str
    description: str
    lethality: LethalitySettingsIn
    combat_duration: CombatDurationSettingsIn
    action_economy: ActionEconomySettingsIn
    hit_rate: HitRateSettingsIn
    saving_throw: SavingThrowSettingsIn
    minion: MinionSettingsIn
    warnings: WarningSettingsIn


class ProfileFromPresetIn(BaseModel):
    preset_name: str
    profile_name: str
    is_default: bool = False


# ── Archetype reference ───────────────────────────────────────────────────────

class CreatureArchetypeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    description: str | None
    typical_traits: list[str] | None
    damage_immunities: list[str] | None
    damage_resistances: list[str] | None
    condition_immunities: list[str] | None
    created_at: datetime
    updated_at: datetime


class CombatRoleArchetypeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    description: str | None
    action_weight: float
    hp_share_tier: str
    ac_profile: str
    damage_profile: str
    is_boss_eligible: bool
    is_minion: bool
    default_attack_count: int
    preferred_conditions: list[str] | None
    created_at: datetime
    updated_at: datetime


class EncounterTemplateSlotOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    encounter_template_id: str
    combat_role_archetype_id: str
    combat_role: CombatRoleArchetypeOut
    default_count: int
    is_required: bool
    sort_order: int
    label: str | None
    hp_share_pct: int | None
    damage_share_pct: int | None
    attacks_per_round: int | None


class EncounterTemplateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    description: str | None
    is_custom: bool
    created_at: datetime
    updated_at: datetime
    slots: list[EncounterTemplateSlotOut] | None = None


class AbilityFlavorOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    damage_type: str
    is_custom: bool
    created_at: datetime


class AbilityFlavorCreate(BaseModel):
    name: str
    damage_type: str


# ── Saved Monster Stat Block ──────────────────────────────────────────────────

class MonsterStatBlockOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    creature_archetype_id: str | None
    combat_role_archetype_id: str
    gm_profile_id: str | None
    is_boss: bool
    level_tier: int
    hp: int
    ac: int
    attack_bonus: int
    save_dc: int
    speed: int
    str_score: int
    dex_score: int
    con_score: int
    int_score: int
    wis_score: int
    cha_score: int
    damage_immunities: list[str] | None
    damage_resistances: list[str] | None
    condition_immunities: list[str] | None
    has_legendary_actions: bool
    legendary_action_count: int
    has_lair_actions: bool
    actions: list[dict[str, Any]] | None
    legendary_actions: list[dict[str, Any]] | None
    lair_actions: list[dict[str, Any]] | None
    is_saved_template: bool
    external_id: str
    image_url: str | None
    tags: list[str]
    notes: str | None
    origin: str
    created_at: datetime
    updated_at: datetime
    # Primary standard turn's total, resolved from damage sources (Task 1.2).
    # None when the monster has no primary standard turn yet. Populated by
    # the router, not derivable from plain ORM attributes.
    damage_per_round: float | None = None


# ── Saved Encounter ───────────────────────────────────────────────────────────

class SavedEncounterMonsterOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    count: int
    sort_order: int
    monster_stat_block: MonsterStatBlockOut
    hp_each: int | None
    ac_override: int | None
    attack_bonus_override: int | None
    name_override: str | None
    damage_override: float | None
    hp_locked: bool
    notes: str | None


class SavedEncounterSummaryOut(BaseModel):
    id: str
    name: str
    difficulty: str
    party_size: int
    party_avg_level: int
    expected_rounds: float
    total_monster_count: int
    created_at: datetime


class SavedEncounterOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    gm_profile_id: str | None
    difficulty: str
    party_size: int
    party_avg_level: int
    party_avg_hp: float
    party_total_hp: float
    party_lowest_hp: int
    party_avg_ac: float
    party_nova_damage: float
    party_sustained_damage: float
    party_avg_attack_bonus: float | None
    expected_rounds: float
    expected_rounds_min: float
    expected_rounds_max: float
    preset_id: str | None
    campaign_id: str | None
    nova_rounds: Decimal
    sustained_rounds: Decimal
    tpk_rounds: Decimal
    target_player_hit_pct: int
    target_monster_hit_pct: int
    baseline_ac: int | None
    balance_mode: str
    model_adjustments: dict[str, Any] | None
    notes: str | None
    status: str
    created_at: datetime
    updated_at: datetime
    encounter_monsters: list[SavedEncounterMonsterOut]

    # Populated explicitly by the router (never from ORM attributes -- these
    # are always computed server side, Combat Planner rework Task 3.3). The
    # defaults only exist so model_validate(encounter, from_attributes=True)
    # succeeds before that explicit override is applied.
    resolved_entries: dict[str, ResolvedMonster] = Field(default_factory=dict)
    tally: TallyResult | None = None

    @computed_field
    @property
    def total_monster_count(self) -> int:
        return sum(m.count for m in self.encounter_monsters)


class PagedEncountersOut(BaseModel):
    items: list[SavedEncounterSummaryOut]
    total: int
    page: int
    per_page: int


class KillOrderOut(BaseModel):
    """All three target-priority strategies' round-by-round curves for one
    encounter (Combat Planner rework Task 6.1, optional)."""

    highest_damage_per_hp: list[KillOrderRoundResult]
    lowest_hp: list[KillOrderRoundResult]
    highest_hp: list[KillOrderRoundResult]


class PagedTemplatesOut(BaseModel):
    items: list[MonsterStatBlockOut]
    total: int
    page: int
    per_page: int


# ── Monster Library (Combat Planner rework Task 3.2) ──────────────────────────

class MonsterActionTextIn(BaseModel):
    """A plain-text legendary/lair action entry (name + description only --
    the combat math for anything that deals damage lives in a damage source
    and turn instead, per the Task 1.4/2.1/3.1 architecture)."""

    name: str
    description: str


class MonsterLibraryCreate(BaseModel):
    name: str
    creature_archetype_id: str | None = None
    combat_role_archetype_id: str | None = None
    is_boss: bool = False
    level_tier: int = Field(1, ge=1, le=4)
    hp: int = Field(..., ge=1)
    ac: int = Field(..., ge=0)
    attack_bonus: int
    save_dc: int = 10
    speed: int = 30
    str_score: int = 10
    dex_score: int = 10
    con_score: int = 10
    int_score: int = 10
    wis_score: int = 10
    cha_score: int = 10
    tags: list[str] = Field(default_factory=list)
    notes: str | None = None
    legendary_actions: list[MonsterActionTextIn] = Field(default_factory=list)
    lair_actions: list[MonsterActionTextIn] = Field(default_factory=list)


class MonsterLibraryUpdate(BaseModel):
    name: str | None = None
    creature_archetype_id: str | None = None
    combat_role_archetype_id: str | None = None
    is_boss: bool | None = None
    level_tier: int | None = Field(None, ge=1, le=4)
    hp: int | None = Field(None, ge=1)
    ac: int | None = Field(None, ge=0)
    attack_bonus: int | None = None
    save_dc: int | None = None
    speed: int | None = None
    str_score: int | None = None
    dex_score: int | None = None
    con_score: int | None = None
    int_score: int | None = None
    wis_score: int | None = None
    cha_score: int | None = None
    tags: list[str] | None = None
    notes: str | None = None
    legendary_actions: list[MonsterActionTextIn] | None = None
    lair_actions: list[MonsterActionTextIn] | None = None


class MonsterLibraryDetailOut(MonsterStatBlockOut):
    damage_sources: list[DamageSourceRead]
    primary_turn: CharacterTurnSummary | None
    derived_actions_text: str


class CombatStatBlockOut(MonsterLibraryDetailOut):
    """A monster's stat block as seen from one combat entry (a planned
    combat's SavedEncounterMonster or the scene enemy linked to it) --
    name/hp/ac/attack_bonus/damage_per_round are the per-combat *effective*
    values (library value unless this entry overrides it), not the library's
    raw stat block (Combat Planner rework Task 5.2)."""

    overrides_applied: bool
    encounter_id: str
    entry_id: str


# ── Name Suggestions (Combat Planner rework Task 3.3; model from Task 1.5) ────

class NameSuggestionCreate(BaseModel):
    kind: Literal["monster", "damage_source"]
    name: str
    gm_profile_id: str
    tags: list[str] = Field(default_factory=list)


class NameSuggestionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    kind: str
    name: str
    tags: list[str] | None
    gm_profile_id: str | None
    is_custom: bool
    created_at: datetime
