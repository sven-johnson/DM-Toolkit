import os
import uuid

from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, model_validator
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from .. import r2
from ..database import get_db
from ..utils import normalize_tag
from ..models import (
    AbilityFlavor,
    ActionEconomySettings,
    CharacterCombatTurn,
    CharacterCombatTurnLineItem,
    CombatDifficultyPreset,
    CombatDurationSettings,
    CombatRoleArchetype,
    CreatureArchetype,
    DamageSource,
    EncounterTemplate,
    EncounterTemplateSlot,
    GMProfile,
    HitRateSettings,
    LethalitySettings,
    MinionSettings,
    MonsterStatBlock,
    NameSuggestion,
    SavingThrowSettings,
    SavedEncounter,
    SavedEncounterMonster,
    WarningSettings,
)
from ..monster_factory_schemas import (
    AbilityFlavorCreate,
    AbilityFlavorOut,
    CombatDifficultyPresetIn,
    CombatDifficultyPresetOut,
    CombatRoleArchetypeOut,
    CreatureArchetypeOut,
    EncounterTemplateOut,
    EncounterTemplateSlotOut,
    GMProfileCreate,
    GMProfileOut,
    GMProfileUpdate,
    MonsterLibraryCreate,
    MonsterLibraryDetailOut,
    MonsterLibraryUpdate,
    MonsterStatBlockOut,
    NameSuggestionCreate,
    NameSuggestionOut,
    PagedEncountersOut,
    PagedTemplatesOut,
    PresetOut,
    ProfileFromPresetIn,
    SavedEncounterMonsterOut,
    SavedEncounterOut,
    SavedEncounterSummaryOut,
)
from ..monster_factory.calculators.derived_actions import (
    DerivedActionSource,
    DerivedActionTurnEntry,
    build_derived_actions_text,
)
from ..monster_factory.calculators.encounter_orchestrator import (
    EncounterCompositionSlot,
    GenerateEncounterInput,
    GeneratedEncounter,
    GeneratedMonster,
    generate_encounter,
    rebalance_encounter,
)
from ..monster_factory.calculators.budget import PartySnapshot, TallyResult
from ..monster_factory.calculators.party_profile import PartyMember
from ..monster_factory.calculators.quickstart import DraftMonsterSlot, DraftPlannedCombat, PresetInput, SlotOverride
from ..monster_factory.export.dndbeyond import DnDBeyondExport, generate_dndbeyond_export
from ..monster_factory.services.character_combat_service import (
    CharacterTurnSummary,
    ConvertManualResult,
    TurnLineItemSummary,
    convert_manual_entries_for_owner,
    enforce_primary_turn,
    get_turn_summary,
    validate_line_item_owner,
)
from ..monster_factory.services.monster_copy_service import copy_monster_stat_block
from ..monster_factory.services.planned_combat_service import (
    ENCOUNTER_LOAD,
    QuickstartRequest,
    apply_preset as _apply_preset_values,
    build_quickstart_draft_for_request,
    compute_encounter_tally,
    distribute_remainder as _distribute_remainder,
    duplicate_encounter as _duplicate_encounter,
    refresh_party as _refresh_party,
    resolve_encounter_entries,
    save_as_template as _save_as_template,
)
from ..routers.combat import LineItemIn, ReorderItem, TurnIn
from ..schemas import DamageSourceCreate, DamageSourceRead, DamageSourceUpdate, DamageSourceUsageOut, DamageSourceUsageTurn, DamageSourceUsageEncounter


# ── Request schemas for new endpoints ─────────────────────────────────────────

class ExportDnDBeyondIn(BaseModel):
    monster: GeneratedMonster


class RebalanceChangesIn(BaseModel):
    composition: list[EncounterCompositionSlot] | None = None
    party_members: list[PartyMember] | None = None
    party_level: int | None = Field(None, ge=1, le=20)
    difficulty: str | None = None


class RebalanceEncounterIn(BaseModel):
    existing_encounter: GeneratedEncounter
    changes: RebalanceChangesIn
    gm_profile_id: str


class SaveEncounterIn(BaseModel):
    """Create a planned combat. Exactly one of three shapes:
    - encounter: the legacy wizard's full GeneratedEncounter output.
    - draft: a DraftPlannedCombat from POST /quickstart, persisted as-is.
    - neither: a blank combat with no entries, filled in afterward via the
      /entries endpoints.
    """

    encounter: GeneratedEncounter | None = None
    draft: DraftPlannedCombat | None = None
    name: str
    gm_profile_id: str | None = None
    campaign_id: str | None = None
    preset_id: str | None = None

    @model_validator(mode="after")
    def _check_shape(self) -> "SaveEncounterIn":
        if self.encounter is not None and self.draft is not None:
            raise ValueError("Provide at most one of encounter or draft, not both")
        return self


class EncounterUpdateIn(BaseModel):
    name: str | None = None
    notes: str | None = None
    status: str | None = None
    nova_rounds: Decimal | None = Field(None, gt=0)
    sustained_rounds: Decimal | None = Field(None, gt=0)
    tpk_rounds: Decimal | None = Field(None, gt=0)
    target_player_hit_pct: int | None = Field(None, ge=5, le=95)
    target_monster_hit_pct: int | None = Field(None, ge=5, le=95)
    baseline_ac: int | None = None
    model_adjustments: dict | None = None
    # Manual party snapshot override, for combats with no campaign_id to
    # refresh-party from (Combat Planner rework Task 4.5).
    party_size: int | None = Field(None, ge=1)
    party_avg_level: int | None = Field(None, ge=1, le=20)
    party_avg_hp: float | None = Field(None, ge=0)
    party_total_hp: float | None = Field(None, ge=0)
    party_lowest_hp: int | None = Field(None, ge=0)
    party_avg_ac: float | None = Field(None, ge=0)
    party_nova_damage: float | None = Field(None, ge=0)
    party_sustained_damage: float | None = Field(None, ge=0)
    party_avg_attack_bonus: float | None = None


class ApplyPresetIn(BaseModel):
    preset_id: str


class DistributeRemainderIn(BaseModel):
    mode: Literal["proportional", "equal"] = "proportional"


class SaveAsTemplateIn(BaseModel):
    name: str
    description: str | None = None


class EncounterTemplateUpdateIn(BaseModel):
    name: str | None = None
    description: str | None = None


class EncounterTemplateSlotUpdateIn(BaseModel):
    label: str | None = None
    default_count: int | None = Field(None, ge=1)
    hp_share_pct: int | None = Field(None, ge=0, le=100)
    damage_share_pct: int | None = Field(None, ge=0, le=100)
    attacks_per_round: int | None = Field(None, ge=1)


class EncounterEntryIn(BaseModel):
    """Either an existing library monster (monster_stat_block_id) or an inline
    combat-local monster, matching the MonsterLibraryCreate field set."""

    monster_stat_block_id: str | None = None
    inline_monster: MonsterLibraryCreate | None = None
    count: int = Field(1, ge=1)
    hp_each: int | None = None
    ac_override: int | None = None
    attack_bonus_override: int | None = None
    name_override: str | None = None
    damage_override: float | None = None
    hp_locked: bool = False
    notes: str | None = None

    @model_validator(mode="after")
    def _check_shape(self) -> "EncounterEntryIn":
        if (self.monster_stat_block_id is None) == (self.inline_monster is None):
            raise ValueError("Provide exactly one of monster_stat_block_id or inline_monster")
        return self


class EncounterEntryUpdateIn(BaseModel):
    count: int | None = Field(None, ge=1)
    hp_each: int | None = None
    ac_override: int | None = None
    attack_bonus_override: int | None = None
    name_override: str | None = None
    damage_override: float | None = None
    hp_locked: bool | None = None
    notes: str | None = None


class EncounterEntryReorderItem(BaseModel):
    id: str
    sort_order: int


class EntryWriteOut(BaseModel):
    entry: SavedEncounterMonsterOut | None = None
    tally: TallyResult


class QuickstartPartyOverrideIn(BaseModel):
    """Lets the wizard's Party step edit what the campaign would otherwise
    supply, without touching the campaign's own characters."""

    party_size: int = Field(..., ge=1)
    total_hp: float = Field(..., ge=0)
    lowest_hp: float = Field(..., ge=0)
    avg_ac: float = Field(..., ge=0)
    avg_attack_bonus: float | None = None
    party_nova: float = Field(..., ge=0)
    party_sustained: float = Field(..., ge=0)


class QuickstartIn(BaseModel):
    template_id: str
    campaign_id: str
    gm_profile_id: str
    preset_id: str | None = None
    preset: PresetInput | None = None
    slot_overrides: dict[str, SlotOverride] = Field(default_factory=dict)
    party_override: QuickstartPartyOverrideIn | None = None

    @model_validator(mode="after")
    def _check_shape(self) -> "QuickstartIn":
        if (self.preset_id is None) == (self.preset is None):
            raise ValueError("Provide exactly one of preset_id or preset")
        return self


class SaveMonsterTemplateIn(BaseModel):
    monster: GeneratedMonster
    name: str
    party_avg_level: int = Field(5, ge=1, le=20)

router = APIRouter()

# ── Preset definitions ────────────────────────────────────────────────────────

_PRESETS: dict[str, dict] = {
    "New Players": {
        "description": "Forgiving settings for new players. Longer fights, reduced lethality, higher player hit rates.",
        "lethality": {
            "threat_turns_trivial": 8.0, "threat_turns_easy": 6.0,
            "threat_turns_medium": 5.0, "threat_turns_hard": 3.5, "threat_turns_deadly": 2.5,
            "damage_smoothing": 0.80, "hp_smoothing": 1.20,
            "one_shot_prevention_threshold": 0.75, "boss_nova_multiplier": 1.2,
            "allow_player_death": False,
        },
        "combat_duration": {
            "target_rounds_trivial": 2.0, "target_rounds_easy": 3.0,
            "target_rounds_medium": 4.0, "target_rounds_hard": 6.0, "target_rounds_deadly": 8.0,
            "round_variance_tolerance": 1.5,
        },
        "action_economy": {
            "multiplier_trivial": 0.5, "multiplier_easy": 0.7, "multiplier_medium": 0.9,
            "multiplier_hard": 1.1, "multiplier_deadly": 1.3,
            "bonus_action_estimate": 0.5, "legendary_action_override": None, "lair_actions_enabled": True,
        },
        "hit_rate": {
            "monster_hit_rate_trivial": 0.35, "monster_hit_rate_easy": 0.45,
            "monster_hit_rate_medium": 0.50, "monster_hit_rate_hard": 0.55, "monster_hit_rate_deadly": 0.60,
            "player_hit_rate_trivial": 0.80, "player_hit_rate_easy": 0.70,
            "player_hit_rate_medium": 0.65, "player_hit_rate_hard": 0.55, "player_hit_rate_deadly": 0.50,
        },
        "saving_throw": {"save_dc_base": 8, "save_dc_proficiency_scaling": True, "save_dc_difficulty_bonus": 0},
        "minion": {"minion_one_hit_kill": False, "minion_hp_fraction": 0.30, "minion_damage_fraction": 0.35},
        "warnings": {
            "warn_nova_threshold": True, "warn_one_shot_risk": True,
            "warn_action_economy_imbalance": True, "warn_round_duration_deviation": True, "show_math": False,
        },
    },
    "Balanced": {
        "description": "The default settings from the algorithm spec. Suitable for most groups.",
        "lethality": {
            "threat_turns_trivial": 6.0, "threat_turns_easy": 5.0,
            "threat_turns_medium": 3.5, "threat_turns_hard": 2.25, "threat_turns_deadly": 1.5,
            "damage_smoothing": 0.85, "hp_smoothing": 1.10,
            "one_shot_prevention_threshold": 0.60, "boss_nova_multiplier": 1.5,
            "allow_player_death": False,
        },
        "combat_duration": {
            "target_rounds_trivial": 1.5, "target_rounds_easy": 2.5,
            "target_rounds_medium": 3.5, "target_rounds_hard": 5.0, "target_rounds_deadly": 6.0,
            "round_variance_tolerance": 1.0,
        },
        "action_economy": {
            "multiplier_trivial": 0.6, "multiplier_easy": 0.8, "multiplier_medium": 1.0,
            "multiplier_hard": 1.2, "multiplier_deadly": 1.4,
            "bonus_action_estimate": 0.5, "legendary_action_override": None, "lair_actions_enabled": True,
        },
        "hit_rate": {
            "monster_hit_rate_trivial": 0.40, "monster_hit_rate_easy": 0.50,
            "monster_hit_rate_medium": 0.60, "monster_hit_rate_hard": 0.65, "monster_hit_rate_deadly": 0.70,
            "player_hit_rate_trivial": 0.75, "player_hit_rate_easy": 0.65,
            "player_hit_rate_medium": 0.55, "player_hit_rate_hard": 0.50, "player_hit_rate_deadly": 0.45,
        },
        "saving_throw": {"save_dc_base": 8, "save_dc_proficiency_scaling": True, "save_dc_difficulty_bonus": 1},
        "minion": {"minion_one_hit_kill": False, "minion_hp_fraction": 0.25, "minion_damage_fraction": 0.40},
        "warnings": {
            "warn_nova_threshold": True, "warn_one_shot_risk": True,
            "warn_action_economy_imbalance": True, "warn_round_duration_deviation": True, "show_math": False,
        },
    },
    "Heroic": {
        "description": "Swift, decisive combat where players feel powerful. Shorter fights, strong player agency.",
        "lethality": {
            "threat_turns_trivial": 5.0, "threat_turns_easy": 4.0,
            "threat_turns_medium": 3.0, "threat_turns_hard": 2.0, "threat_turns_deadly": 1.25,
            "damage_smoothing": 0.90, "hp_smoothing": 1.0,
            "one_shot_prevention_threshold": 0.65, "boss_nova_multiplier": 1.5,
            "allow_player_death": False,
        },
        "combat_duration": {
            "target_rounds_trivial": 1.0, "target_rounds_easy": 2.0,
            "target_rounds_medium": 3.0, "target_rounds_hard": 4.0, "target_rounds_deadly": 5.0,
            "round_variance_tolerance": 0.75,
        },
        "action_economy": {
            "multiplier_trivial": 0.6, "multiplier_easy": 0.8, "multiplier_medium": 1.0,
            "multiplier_hard": 1.2, "multiplier_deadly": 1.4,
            "bonus_action_estimate": 0.5, "legendary_action_override": None, "lair_actions_enabled": True,
        },
        "hit_rate": {
            "monster_hit_rate_trivial": 0.40, "monster_hit_rate_easy": 0.50,
            "monster_hit_rate_medium": 0.60, "monster_hit_rate_hard": 0.65, "monster_hit_rate_deadly": 0.70,
            "player_hit_rate_trivial": 0.80, "player_hit_rate_easy": 0.70,
            "player_hit_rate_medium": 0.60, "player_hit_rate_hard": 0.55, "player_hit_rate_deadly": 0.50,
        },
        "saving_throw": {"save_dc_base": 8, "save_dc_proficiency_scaling": True, "save_dc_difficulty_bonus": 1},
        "minion": {"minion_one_hit_kill": True, "minion_hp_fraction": 0.20, "minion_damage_fraction": 0.40},
        "warnings": {
            "warn_nova_threshold": True, "warn_one_shot_risk": True,
            "warn_action_economy_imbalance": True, "warn_round_duration_deviation": True, "show_math": False,
        },
    },
    "Optimizer Table": {
        "description": "Calibrated for experienced min-maxers. Higher monster effectiveness; show-math enabled.",
        "lethality": {
            "threat_turns_trivial": 4.0, "threat_turns_easy": 3.5,
            "threat_turns_medium": 2.5, "threat_turns_hard": 1.75, "threat_turns_deadly": 1.25,
            "damage_smoothing": 0.85, "hp_smoothing": 1.05,
            "one_shot_prevention_threshold": 0.55, "boss_nova_multiplier": 1.75,
            "allow_player_death": True,
        },
        "combat_duration": {
            "target_rounds_trivial": 1.5, "target_rounds_easy": 2.5,
            "target_rounds_medium": 3.5, "target_rounds_hard": 5.0, "target_rounds_deadly": 6.0,
            "round_variance_tolerance": 0.75,
        },
        "action_economy": {
            "multiplier_trivial": 0.6, "multiplier_easy": 0.9, "multiplier_medium": 1.1,
            "multiplier_hard": 1.3, "multiplier_deadly": 1.5,
            "bonus_action_estimate": 0.6, "legendary_action_override": None, "lair_actions_enabled": True,
        },
        "hit_rate": {
            "monster_hit_rate_trivial": 0.45, "monster_hit_rate_easy": 0.55,
            "monster_hit_rate_medium": 0.65, "monster_hit_rate_hard": 0.70, "monster_hit_rate_deadly": 0.75,
            "player_hit_rate_trivial": 0.70, "player_hit_rate_easy": 0.60,
            "player_hit_rate_medium": 0.50, "player_hit_rate_hard": 0.45, "player_hit_rate_deadly": 0.40,
        },
        "saving_throw": {"save_dc_base": 8, "save_dc_proficiency_scaling": True, "save_dc_difficulty_bonus": 2},
        "minion": {"minion_one_hit_kill": False, "minion_hp_fraction": 0.20, "minion_damage_fraction": 0.45},
        "warnings": {
            "warn_nova_threshold": True, "warn_one_shot_risk": True,
            "warn_action_economy_imbalance": True, "warn_round_duration_deviation": True, "show_math": True,
        },
    },
    "Meat Grinder": {
        "description": "Brutal and unforgiving. Short, lethal fights where every decision matters.",
        "lethality": {
            "threat_turns_trivial": 4.0, "threat_turns_easy": 3.0,
            "threat_turns_medium": 2.0, "threat_turns_hard": 1.5, "threat_turns_deadly": 1.0,
            "damage_smoothing": 1.0, "hp_smoothing": 0.90,
            "one_shot_prevention_threshold": 0.40, "boss_nova_multiplier": 2.0,
            "allow_player_death": True,
        },
        "combat_duration": {
            "target_rounds_trivial": 1.0, "target_rounds_easy": 1.5,
            "target_rounds_medium": 2.5, "target_rounds_hard": 4.0, "target_rounds_deadly": 5.0,
            "round_variance_tolerance": 0.5,
        },
        "action_economy": {
            "multiplier_trivial": 0.7, "multiplier_easy": 0.9, "multiplier_medium": 1.1,
            "multiplier_hard": 1.4, "multiplier_deadly": 1.6,
            "bonus_action_estimate": 0.5, "legendary_action_override": None, "lair_actions_enabled": True,
        },
        "hit_rate": {
            "monster_hit_rate_trivial": 0.50, "monster_hit_rate_easy": 0.60,
            "monster_hit_rate_medium": 0.65, "monster_hit_rate_hard": 0.70, "monster_hit_rate_deadly": 0.75,
            "player_hit_rate_trivial": 0.65, "player_hit_rate_easy": 0.55,
            "player_hit_rate_medium": 0.50, "player_hit_rate_hard": 0.45, "player_hit_rate_deadly": 0.40,
        },
        "saving_throw": {"save_dc_base": 10, "save_dc_proficiency_scaling": True, "save_dc_difficulty_bonus": 2},
        "minion": {"minion_one_hit_kill": True, "minion_hp_fraction": 0.15, "minion_damage_fraction": 0.50},
        "warnings": {
            "warn_nova_threshold": True, "warn_one_shot_risk": True,
            "warn_action_economy_imbalance": True, "warn_round_duration_deviation": True, "show_math": False,
        },
    },
}

# ── Helpers ───────────────────────────────────────────────────────────────────

_PROFILE_LOAD_OPTIONS = [
    selectinload(GMProfile.lethality),
    selectinload(GMProfile.combat_duration),
    selectinload(GMProfile.action_economy),
    selectinload(GMProfile.hit_rate),
    selectinload(GMProfile.saving_throw),
    selectinload(GMProfile.minion),
    selectinload(GMProfile.warnings),
    selectinload(GMProfile.difficulty_presets),
]

# name, sort_order, nova_rounds, sustained_rounds, tpk_rounds, player_hit_pct, monster_hit_pct
_DEFAULT_DIFFICULTY_PRESETS = [
    ("Easy", 0, "1.0", "1.0", "8.0", 65, 50),
    ("Medium", 1, "1.0", "2.0", "6.0", 55, 60),
    ("Hard", 2, "2.0", "2.0", "4.5", 50, 65),
    ("Lethal", 3, "2.0", "3.0", "3.0", 45, 70),
]


def _attach_difficulty_presets(db: Session, profile_id: str) -> None:
    for name, sort_order, nova, sustained, tpk, player_pct, monster_pct in _DEFAULT_DIFFICULTY_PRESETS:
        db.add(CombatDifficultyPreset(
            id=str(uuid.uuid4()), gm_profile_id=profile_id, name=name, sort_order=sort_order,
            nova_rounds=nova, sustained_rounds=sustained, tpk_rounds=tpk,
            target_player_hit_pct=player_pct, target_monster_hit_pct=monster_pct,
        ))


def _get_profile_or_404(db: Session, profile_id: str) -> GMProfile:
    profile = (
        db.query(GMProfile)
        .options(*_PROFILE_LOAD_OPTIONS)
        .filter(GMProfile.id == profile_id)
        .first()
    )
    if not profile:
        raise HTTPException(status_code=404, detail="Profile not found")
    return profile


def _attach_settings(db: Session, profile_id: str, body: GMProfileCreate | GMProfileUpdate) -> None:
    db.add(LethalitySettings(id=str(uuid.uuid4()), gm_profile_id=profile_id, **body.lethality.model_dump()))
    db.add(CombatDurationSettings(id=str(uuid.uuid4()), gm_profile_id=profile_id, **body.combat_duration.model_dump()))
    db.add(ActionEconomySettings(id=str(uuid.uuid4()), gm_profile_id=profile_id, **body.action_economy.model_dump()))
    db.add(HitRateSettings(id=str(uuid.uuid4()), gm_profile_id=profile_id, **body.hit_rate.model_dump()))
    db.add(SavingThrowSettings(id=str(uuid.uuid4()), gm_profile_id=profile_id, **body.saving_throw.model_dump()))
    db.add(MinionSettings(id=str(uuid.uuid4()), gm_profile_id=profile_id, **body.minion.model_dump()))
    db.add(WarningSettings(id=str(uuid.uuid4()), gm_profile_id=profile_id, **body.warnings.model_dump()))


def _update_settings(profile: GMProfile, body: GMProfileUpdate) -> None:
    for field, value in body.lethality.model_dump().items():
        setattr(profile.lethality, field, value)
    for field, value in body.combat_duration.model_dump().items():
        setattr(profile.combat_duration, field, value)
    for field, value in body.action_economy.model_dump().items():
        setattr(profile.action_economy, field, value)
    for field, value in body.hit_rate.model_dump().items():
        setattr(profile.hit_rate, field, value)
    for field, value in body.saving_throw.model_dump().items():
        setattr(profile.saving_throw, field, value)
    for field, value in body.minion.model_dump().items():
        setattr(profile.minion, field, value)
    for field, value in body.warnings.model_dump().items():
        setattr(profile.warnings, field, value)


# ── GM Profile endpoints ──────────────────────────────────────────────────────

@router.get("/profiles/presets", response_model=list[PresetOut])
def list_presets() -> list[PresetOut]:
    return [
        PresetOut(name=name, **data)
        for name, data in _PRESETS.items()
    ]


@router.post("/profiles/from-preset", response_model=GMProfileOut, status_code=201)
def create_from_preset(body: ProfileFromPresetIn, db: Session = Depends(get_db)) -> GMProfileOut:
    if body.preset_name not in _PRESETS:
        raise HTTPException(status_code=404, detail=f"Preset '{body.preset_name}' not found")

    preset = _PRESETS[body.preset_name]
    create_body = GMProfileCreate(
        name=body.profile_name,
        is_default=body.is_default,
        **{k: v for k, v in preset.items() if k != "description"},
    )
    return _do_create_profile(db, create_body)


@router.get("/profiles", response_model=list[GMProfileOut])
def list_profiles(db: Session = Depends(get_db)) -> list[GMProfileOut]:
    return (
        db.query(GMProfile)
        .options(*_PROFILE_LOAD_OPTIONS)
        .order_by(GMProfile.created_at)
        .all()
    )


@router.post("/profiles", response_model=GMProfileOut, status_code=201)
def create_profile(body: GMProfileCreate, db: Session = Depends(get_db)) -> GMProfileOut:
    return _do_create_profile(db, body)


@router.get("/profiles/{profile_id}", response_model=GMProfileOut)
def get_profile(profile_id: str, db: Session = Depends(get_db)) -> GMProfileOut:
    return _get_profile_or_404(db, profile_id)


@router.put("/profiles/{profile_id}", response_model=GMProfileOut)
def update_profile(profile_id: str, body: GMProfileUpdate, db: Session = Depends(get_db)) -> GMProfileOut:
    profile = _get_profile_or_404(db, profile_id)
    profile.name = body.name
    _update_settings(profile, body)
    db.commit()
    db.refresh(profile)
    return profile


@router.delete("/profiles/{profile_id}", status_code=204)
def delete_profile(profile_id: str, db: Session = Depends(get_db)) -> Response:
    profile = _get_profile_or_404(db, profile_id)

    if profile.is_default:
        raise HTTPException(status_code=400, detail="Cannot delete the default profile. Set another profile as default first.")

    total = db.query(GMProfile).count()
    if total <= 1:
        raise HTTPException(status_code=400, detail="Cannot delete the only profile.")

    db.delete(profile)
    db.commit()
    return Response(status_code=204)


@router.post("/profiles/{profile_id}/set-default", response_model=GMProfileOut)
def set_default_profile(profile_id: str, db: Session = Depends(get_db)) -> GMProfileOut:
    profile = _get_profile_or_404(db, profile_id)

    db.query(GMProfile).filter(GMProfile.is_default == True).update(  # noqa: E712
        {"is_default": False}, synchronize_session=False
    )
    profile.is_default = True
    db.commit()
    db.refresh(profile)
    return profile


def _do_create_profile(db: Session, body: GMProfileCreate) -> GMProfile:
    if body.is_default:
        db.query(GMProfile).filter(GMProfile.is_default == True).update(  # noqa: E712
            {"is_default": False}, synchronize_session=False
        )

    profile_id = str(uuid.uuid4())
    profile = GMProfile(id=profile_id, name=body.name, is_default=body.is_default)
    db.add(profile)
    _attach_settings(db, profile_id, body)
    _attach_difficulty_presets(db, profile_id)
    db.commit()
    return _get_profile_or_404(db, profile_id)


# ── Combat Difficulty Presets (Combat Planner rework Task 3.3) ───────────────

def _get_preset_or_404(db: Session, profile_id: str, preset_id: str) -> CombatDifficultyPreset:
    preset = db.query(CombatDifficultyPreset).filter(
        CombatDifficultyPreset.id == preset_id,
        CombatDifficultyPreset.gm_profile_id == profile_id,
    ).first()
    if not preset:
        raise HTTPException(status_code=404, detail="Preset not found")
    return preset


@router.get("/profiles/{profile_id}/presets", response_model=list[CombatDifficultyPresetOut])
def list_profile_presets(profile_id: str, db: Session = Depends(get_db)):
    _get_profile_or_404(db, profile_id)
    return (
        db.query(CombatDifficultyPreset)
        .filter(CombatDifficultyPreset.gm_profile_id == profile_id)
        .order_by(CombatDifficultyPreset.sort_order)
        .all()
    )


@router.post("/profiles/{profile_id}/presets", response_model=CombatDifficultyPresetOut, status_code=201)
def create_profile_preset(profile_id: str, body: CombatDifficultyPresetIn, db: Session = Depends(get_db)):
    _get_profile_or_404(db, profile_id)
    preset = CombatDifficultyPreset(id=str(uuid.uuid4()), gm_profile_id=profile_id, **body.model_dump())
    db.add(preset)
    db.commit()
    db.refresh(preset)
    return preset


@router.put("/profiles/{profile_id}/presets/{preset_id}", response_model=CombatDifficultyPresetOut)
def update_profile_preset(
    profile_id: str, preset_id: str, body: CombatDifficultyPresetIn, db: Session = Depends(get_db)
):
    preset = _get_preset_or_404(db, profile_id, preset_id)
    for field, value in body.model_dump().items():
        setattr(preset, field, value)
    db.commit()
    db.refresh(preset)
    return preset


@router.delete("/profiles/{profile_id}/presets/{preset_id}", status_code=204)
def delete_profile_preset(profile_id: str, preset_id: str, db: Session = Depends(get_db)) -> Response:
    preset = _get_preset_or_404(db, profile_id, preset_id)
    db.delete(preset)
    db.commit()
    return Response(status_code=204)


# ── Archetype reference endpoints ─────────────────────────────────────────────

@router.get("/creature-archetypes", response_model=list[CreatureArchetypeOut])
def list_creature_archetypes(db: Session = Depends(get_db)) -> list[CreatureArchetypeOut]:
    return db.query(CreatureArchetype).order_by(CreatureArchetype.name).all()


@router.get("/combat-roles", response_model=list[CombatRoleArchetypeOut])
def list_combat_roles(db: Session = Depends(get_db)) -> list[CombatRoleArchetypeOut]:
    return db.query(CombatRoleArchetype).order_by(CombatRoleArchetype.name).all()


@router.get("/encounter-templates", response_model=list[EncounterTemplateOut])
def list_encounter_templates(db: Session = Depends(get_db)) -> list[EncounterTemplateOut]:
    return db.query(EncounterTemplate).order_by(EncounterTemplate.name).all()


@router.get("/encounter-templates/{template_id}/slots", response_model=list[EncounterTemplateSlotOut])
def list_template_slots(template_id: str, db: Session = Depends(get_db)) -> list[EncounterTemplateSlotOut]:
    template = db.query(EncounterTemplate).filter(EncounterTemplate.id == template_id).first()
    if not template:
        raise HTTPException(status_code=404, detail="Encounter template not found")

    return (
        db.query(EncounterTemplateSlot)
        .options(selectinload(EncounterTemplateSlot.combat_role))
        .filter(EncounterTemplateSlot.encounter_template_id == template_id)
        .order_by(EncounterTemplateSlot.sort_order)
        .all()
    )


@router.get("/ability-flavors", response_model=list[AbilityFlavorOut])
def list_ability_flavors(db: Session = Depends(get_db)) -> list[AbilityFlavorOut]:
    return db.query(AbilityFlavor).order_by(AbilityFlavor.name).all()


# ── Custom ability flavor endpoints ───────────────────────────────────────────

@router.post("/ability-flavors", response_model=AbilityFlavorOut, status_code=201)
def create_ability_flavor(body: AbilityFlavorCreate, db: Session = Depends(get_db)) -> AbilityFlavorOut:
    flavor = AbilityFlavor(
        id=str(uuid.uuid4()),
        name=body.name,
        damage_type=body.damage_type,
        is_custom=True,
    )
    db.add(flavor)
    db.commit()
    db.refresh(flavor)
    return flavor


@router.delete("/ability-flavors/{flavor_id}", status_code=204)
def delete_ability_flavor(flavor_id: str, db: Session = Depends(get_db)) -> Response:
    flavor = db.query(AbilityFlavor).filter(AbilityFlavor.id == flavor_id).first()
    if not flavor:
        raise HTTPException(status_code=404, detail="Ability flavor not found")
    if not flavor.is_custom:
        raise HTTPException(status_code=403, detail="Cannot delete seeded ability flavors.")

    db.delete(flavor)
    db.commit()
    return Response(status_code=204)


# ── Encounter template detail (full with slots) ───────────────────────────────

@router.get("/encounter-templates/{template_id}", response_model=EncounterTemplateOut)
def get_encounter_template(template_id: str, db: Session = Depends(get_db)) -> EncounterTemplateOut:
    template = (
        db.query(EncounterTemplate)
        .options(selectinload(EncounterTemplate.slots).selectinload(EncounterTemplateSlot.combat_role))
        .filter(EncounterTemplate.id == template_id)
        .first()
    )
    if not template:
        raise HTTPException(status_code=404, detail="Encounter template not found")
    return template


@router.put("/encounter-templates/{template_id}", response_model=EncounterTemplateOut)
def update_encounter_template(
    template_id: str, body: EncounterTemplateUpdateIn, db: Session = Depends(get_db)
) -> EncounterTemplateOut:
    template = (
        db.query(EncounterTemplate)
        .options(selectinload(EncounterTemplate.slots).selectinload(EncounterTemplateSlot.combat_role))
        .filter(EncounterTemplate.id == template_id)
        .first()
    )
    if not template:
        raise HTTPException(status_code=404, detail="Encounter template not found")
    if not template.is_custom:
        raise HTTPException(status_code=403, detail="Cannot edit seeded encounter templates.")
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(template, field, value)
    db.commit()
    db.refresh(template)
    return template


@router.put(
    "/encounter-templates/{template_id}/slots/{slot_id}", response_model=EncounterTemplateSlotOut
)
def update_encounter_template_slot(
    template_id: str, slot_id: str, body: EncounterTemplateSlotUpdateIn, db: Session = Depends(get_db)
) -> EncounterTemplateSlotOut:
    template = db.query(EncounterTemplate).filter(EncounterTemplate.id == template_id).first()
    if not template:
        raise HTTPException(status_code=404, detail="Encounter template not found")
    if not template.is_custom:
        raise HTTPException(status_code=403, detail="Cannot edit seeded encounter templates.")
    slot = (
        db.query(EncounterTemplateSlot)
        .options(selectinload(EncounterTemplateSlot.combat_role))
        .filter(
            EncounterTemplateSlot.id == slot_id,
            EncounterTemplateSlot.encounter_template_id == template_id,
        )
        .first()
    )
    if not slot:
        raise HTTPException(status_code=404, detail="Template slot not found")
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(slot, field, value)
    db.commit()
    db.refresh(slot)
    return slot


@router.delete("/encounter-templates/{template_id}", status_code=204)
def delete_encounter_template(template_id: str, db: Session = Depends(get_db)) -> Response:
    template = db.query(EncounterTemplate).filter(EncounterTemplate.id == template_id).first()
    if not template:
        raise HTTPException(status_code=404, detail="Encounter template not found")
    if not template.is_custom:
        raise HTTPException(status_code=403, detail="Cannot delete seeded encounter templates.")
    db.delete(template)
    db.commit()
    return Response(status_code=204)


# ── Calculation endpoints (no persistence) ───────────────────────────────────

@router.post("/generate", response_model=GeneratedEncounter)
def generate(body: GenerateEncounterInput, db: Session = Depends(get_db)):
    try:
        return generate_encounter(body, db)
    except ValueError as exc:
        return _mf_error(400, "INVALID_INPUT", str(exc))


@router.post("/rebalance", response_model=GeneratedEncounter)
def rebalance(body: RebalanceEncounterIn, db: Session = Depends(get_db)):
    try:
        return rebalance_encounter(
            existing=body.existing_encounter,
            new_composition=body.changes.composition,
            new_party_members=body.changes.party_members,
            new_party_level=body.changes.party_level,
            new_difficulty=body.changes.difficulty,
            gm_profile_id=body.gm_profile_id,
            db=db,
        )
    except ValueError as exc:
        return _mf_error(400, "INVALID_INPUT", str(exc))


# ── Persistence: Saved Encounters ─────────────────────────────────────────────

_ENCOUNTER_LOAD = ENCOUNTER_LOAD  # local alias kept so existing call sites below read unchanged


def _encounter_out(encounter: SavedEncounter, db: Session) -> SavedEncounterOut:
    """Tally and resolved entries are always computed live, never stored
    (Combat Planner rework Task 3.3)."""
    resolved = resolve_encounter_entries(encounter, db)
    tally = compute_encounter_tally(encounter, db, resolved)
    base = SavedEncounterOut.model_validate(encounter, from_attributes=True)
    return base.model_copy(update={"resolved_entries": resolved, "tally": tally})


def _get_encounter_or_404(encounter_id: str, db: Session):
    encounter = (
        db.query(SavedEncounter)
        .options(*_ENCOUNTER_LOAD)
        .filter(SavedEncounter.id == encounter_id)
        .first()
    )
    if not encounter:
        return None, _mf_error(404, "ENCOUNTER_NOT_FOUND", f"Encounter {encounter_id!r} not found")
    return encounter, None


def _materialize_draft_slot(
    slot: DraftMonsterSlot, db: Session, *, party_avg_level: int, gm_profile_id: str | None
) -> MonsterStatBlock:
    """Turn one quickstart draft slot into a real combat-local monster, with
    its damage source and a primary standard turn, so it behaves exactly like
    any other entry once persisted."""
    role = db.query(CombatRoleArchetype).filter(CombatRoleArchetype.name == slot.combat_role_name).first()
    role_id = role.id if role else _get_or_create_custom_role(db).id

    monster = MonsterStatBlock(
        id=str(uuid.uuid4()), name=slot.label, combat_role_archetype_id=role_id,
        gm_profile_id=gm_profile_id, level_tier=_level_tier(party_avg_level),
        hp=slot.hp_each, ac=slot.suggested_ac if slot.suggested_ac is not None else 10,
        attack_bonus=slot.suggested_attack_bonus, save_dc=10,
        is_saved_template=False, origin="quickstart",
    )
    db.add(monster)
    db.flush()

    source = DamageSource(
        monster_stat_block_id=monster.id, name=slot.damage_source.name,
        damage_dice_count=slot.damage_source.damage_dice_count,
        damage_die_size=slot.damage_source.damage_die_size,
        flat_modifier=slot.damage_source.flat_modifier, usage_type="at_will",
    )
    db.add(source)
    db.flush()

    turn = CharacterCombatTurn(
        monster_stat_block_id=monster.id, name="Standard", turn_type="standard", is_primary=True,
    )
    db.add(turn)
    db.flush()
    db.add(CharacterCombatTurnLineItem(
        turn_id=turn.id, damage_source_id=source.id, quantity=slot.damage_source.quantity,
    ))
    return monster


@router.post("/encounters", response_model=SavedEncounterOut, status_code=201)
def save_encounter(body: SaveEncounterIn, db: Session = Depends(get_db)):
    encounter_id = str(uuid.uuid4())

    if body.encounter is not None:
        enc = body.encounter
        role_names = list({m.combat_role_name for m in enc.monsters})
        creature_names = list({m.creature_archetype_name for m in enc.monsters})
        roles = {
            r.name: r
            for r in db.query(CombatRoleArchetype).filter(CombatRoleArchetype.name.in_(role_names)).all()
        }
        creatures = {
            c.name: c
            for c in db.query(CreatureArchetype).filter(CreatureArchetype.name.in_(creature_names)).all()
        }

        saved_enc = SavedEncounter(
            id=encounter_id, name=body.name, gm_profile_id=body.gm_profile_id,
            campaign_id=body.campaign_id, preset_id=body.preset_id,
            difficulty=enc.difficulty,
            party_size=enc.party_profile.party_size, party_avg_level=enc.party_profile.avg_level,
            party_avg_hp=enc.party_profile.avg_hp, party_total_hp=enc.party_profile.total_hp,
            party_lowest_hp=enc.party_profile.lowest_hp, party_avg_ac=enc.party_profile.avg_ac,
            party_nova_damage=enc.party_profile.party_nova,
            party_sustained_damage=enc.party_profile.party_sustained,
            party_avg_attack_bonus=enc.party_profile.avg_attack_bonus,
            expected_rounds=enc.expected_rounds, expected_rounds_min=enc.expected_rounds_min,
            expected_rounds_max=enc.expected_rounds_max,
        )
        db.add(saved_enc)

        for sort_idx, monster in enumerate(enc.monsters):
            role = roles.get(monster.combat_role_name)
            if not role:
                db.rollback()
                return _mf_error(400, "ROLE_NOT_FOUND",
                                 f"Combat role {monster.combat_role_name!r} not found in database")

            creature = creatures.get(monster.creature_archetype_name)
            stat_block = _build_stat_block(
                name=monster.creature_archetype_name,
                monster=monster,
                party_avg_level=enc.party_profile.avg_level,
                combat_role_id=role.id,
                creature_archetype_id=creature.id if creature else None,
                creature_orm=creature,
                gm_profile_id=body.gm_profile_id,
                is_template=False,
            )
            db.add(stat_block)
            db.flush()

            db.add(SavedEncounterMonster(
                id=str(uuid.uuid4()),
                saved_encounter_id=encounter_id,
                monster_stat_block_id=stat_block.id,
                count=monster.count,
                sort_order=sort_idx,
            ))

    elif body.draft is not None:
        if not body.preset_id:
            return _mf_error(400, "PRESET_REQUIRED", "preset_id is required when creating from a draft")
        preset = db.query(CombatDifficultyPreset).filter(CombatDifficultyPreset.id == body.preset_id).first()
        if not preset:
            return _mf_error(404, "PRESET_NOT_FOUND", f"Preset {body.preset_id!r} not found")

        draft = body.draft
        saved_enc = SavedEncounter(
            id=encounter_id, name=body.name, gm_profile_id=body.gm_profile_id,
            campaign_id=body.campaign_id, preset_id=body.preset_id,
            difficulty="medium",
            party_size=1, party_avg_level=1, party_avg_hp=0.0, party_total_hp=0.0,
            party_lowest_hp=0, party_avg_ac=0.0, party_nova_damage=0.0, party_sustained_damage=0.0,
            expected_rounds=0.0, expected_rounds_min=0.0, expected_rounds_max=0.0,
            nova_rounds=preset.nova_rounds, sustained_rounds=preset.sustained_rounds,
            tpk_rounds=preset.tpk_rounds, target_player_hit_pct=preset.target_player_hit_pct,
            target_monster_hit_pct=preset.target_monster_hit_pct,
        )
        db.add(saved_enc)
        db.flush()

        if body.campaign_id:
            # Same reasoning as the blank-combat branch below: a campaign
            # with no characters yet can't fail the whole create. The
            # quickstart wizard's own party_override step is exactly how the
            # DM supplies party numbers in that case (Task 4.8), applied by
            # the caller as a follow-up update after this create succeeds.
            try:
                _refresh_party(saved_enc, db)
            except ValueError:
                pass

        for sort_idx, slot in enumerate(draft.slots):
            slot_monster = _materialize_draft_slot(
                slot, db, party_avg_level=saved_enc.party_avg_level or 1, gm_profile_id=body.gm_profile_id,
            )
            db.add(SavedEncounterMonster(
                id=str(uuid.uuid4()), saved_encounter_id=encounter_id,
                monster_stat_block_id=slot_monster.id, count=slot.count, sort_order=sort_idx,
            ))

    else:
        # Blank combat -- entries are added afterward via /entries.
        saved_enc = SavedEncounter(
            id=encounter_id, name=body.name, gm_profile_id=body.gm_profile_id,
            campaign_id=body.campaign_id, preset_id=body.preset_id,
            difficulty="medium",
            party_size=1, party_avg_level=1, party_avg_hp=0.0, party_total_hp=0.0,
            party_lowest_hp=0, party_avg_ac=0.0, party_nova_damage=0.0, party_sustained_damage=0.0,
            expected_rounds=0.0, expected_rounds_min=0.0, expected_rounds_max=0.0,
        )
        db.add(saved_enc)
        db.flush()
        if body.campaign_id:
            # A brand-new campaign has no characters yet -- that's exactly
            # the "combat without usable party data" case the builder's
            # manual override exists for, so leave the zero-default
            # snapshot in place rather than failing the whole create
            # (Combat Planner rework Task 4.5).
            try:
                _refresh_party(saved_enc, db)
            except ValueError:
                pass

    db.commit()
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error
    return _encounter_out(encounter, db)


@router.get("/encounters", response_model=PagedEncountersOut)
def list_encounters(
    name: str | None = Query(None),
    status: str | None = Query(None),
    campaign_id: str | None = Query(None),
    preset_id: str | None = Query(None),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> PagedEncountersOut:
    query = db.query(SavedEncounter)
    if name:
        query = query.filter(SavedEncounter.name.ilike(f"%{name}%"))
    if status:
        query = query.filter(SavedEncounter.status == status)
    if campaign_id:
        query = query.filter(SavedEncounter.campaign_id == campaign_id)
    if preset_id:
        query = query.filter(SavedEncounter.preset_id == preset_id)

    offset = (page - 1) * per_page
    total  = query.count()
    rows   = (
        query.options(*_ENCOUNTER_LOAD)
        .order_by(SavedEncounter.created_at.desc())
        .offset(offset).limit(per_page)
        .all()
    )
    items = [
        SavedEncounterSummaryOut(
            id=r.id,
            name=r.name,
            difficulty=r.difficulty,
            party_size=r.party_size,
            party_avg_level=r.party_avg_level,
            expected_rounds=r.expected_rounds,
            total_monster_count=sum(m.count for m in r.encounter_monsters),
            created_at=r.created_at,
        )
        for r in rows
    ]
    return PagedEncountersOut(items=items, total=total, page=page, per_page=per_page)


@router.get("/encounters/{encounter_id}", response_model=SavedEncounterOut)
def get_encounter(encounter_id: str, db: Session = Depends(get_db)):
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error
    return _encounter_out(encounter, db)


@router.put("/encounters/{encounter_id}", response_model=SavedEncounterOut)
def update_encounter(encounter_id: str, body: EncounterUpdateIn, db: Session = Depends(get_db)):
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(encounter, field, value)
    db.commit()
    encounter, error = _get_encounter_or_404(encounter_id, db)
    return _encounter_out(encounter, db)


@router.delete("/encounters/{encounter_id}", status_code=204)
def delete_encounter(encounter_id: str, db: Session = Depends(get_db)) -> Response:
    encounter = (
        db.query(SavedEncounter)
        .options(*_ENCOUNTER_LOAD)
        .filter(SavedEncounter.id == encounter_id)
        .first()
    )
    if not encounter:
        return _mf_error(404, "ENCOUNTER_NOT_FOUND", f"Encounter {encounter_id!r} not found")

    # Collect non-template stat block IDs before the cascade wipes the join rows
    non_template_ids = [
        m.monster_stat_block_id
        for m in encounter.encounter_monsters
        if not m.monster_stat_block.is_saved_template
    ]

    db.delete(encounter)   # cascades to SavedEncounterMonster rows
    db.flush()

    if non_template_ids:
        db.query(MonsterStatBlock).filter(
            MonsterStatBlock.id.in_(non_template_ids)
        ).delete(synchronize_session=False)

    db.commit()
    return Response(status_code=204)


@router.post("/encounters/{encounter_id}/duplicate", response_model=SavedEncounterOut, status_code=201)
def duplicate_encounter_endpoint(encounter_id: str, db: Session = Depends(get_db)):
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error
    copy = _duplicate_encounter(encounter, db)
    db.commit()
    copy, error = _get_encounter_or_404(copy.id, db)
    return _encounter_out(copy, db)


@router.post("/encounters/{encounter_id}/refresh-party", response_model=SavedEncounterOut)
def refresh_encounter_party(encounter_id: str, db: Session = Depends(get_db)):
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error
    try:
        _refresh_party(encounter, db)
    except ValueError as exc:
        return _mf_error(400, "INVALID_INPUT", str(exc))
    db.commit()
    encounter, error = _get_encounter_or_404(encounter_id, db)
    return _encounter_out(encounter, db)


@router.post("/encounters/{encounter_id}/apply-preset", response_model=SavedEncounterOut)
def apply_encounter_preset(encounter_id: str, body: ApplyPresetIn, db: Session = Depends(get_db)):
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error
    preset = db.query(CombatDifficultyPreset).filter(CombatDifficultyPreset.id == body.preset_id).first()
    if not preset:
        return _mf_error(404, "PRESET_NOT_FOUND", f"Preset {body.preset_id!r} not found")
    _apply_preset_values(encounter, preset)
    db.commit()
    encounter, error = _get_encounter_or_404(encounter_id, db)
    return _encounter_out(encounter, db)


@router.post("/encounters/{encounter_id}/distribute-remainder", response_model=SavedEncounterOut)
def distribute_encounter_remainder(
    encounter_id: str, body: DistributeRemainderIn, db: Session = Depends(get_db)
):
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error
    _distribute_remainder(encounter, body.mode, db)
    db.commit()
    encounter, error = _get_encounter_or_404(encounter_id, db)
    return _encounter_out(encounter, db)


@router.post("/encounters/{encounter_id}/save-as-template", response_model=EncounterTemplateOut, status_code=201)
def save_encounter_as_template(
    encounter_id: str, body: SaveAsTemplateIn, db: Session = Depends(get_db)
):
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error
    template = _save_as_template(encounter, body.name, body.description, db)
    db.commit()
    return (
        db.query(EncounterTemplate)
        .options(selectinload(EncounterTemplate.slots).selectinload(EncounterTemplateSlot.combat_role))
        .filter(EncounterTemplate.id == template.id)
        .first()
    )


# ── Planned combat entries (Combat Planner rework Task 3.3) ──────────────────

def _get_entry_or_404(encounter_id: str, entry_id: str, db: Session):
    entry = db.query(SavedEncounterMonster).filter(
        SavedEncounterMonster.id == entry_id,
        SavedEncounterMonster.saved_encounter_id == encounter_id,
    ).first()
    if not entry:
        return None, _mf_error(404, "ENTRY_NOT_FOUND", f"Entry {entry_id!r} not found")
    return entry, None


# Reorder registered before the parameterized /{entry_id} routes -- same
# routing-collision avoidance as combat.py's identical pattern.
@router.put("/encounters/{encounter_id}/entries/reorder", response_model=EntryWriteOut)
def reorder_encounter_entries(
    encounter_id: str, body: list[EncounterEntryReorderItem], db: Session = Depends(get_db)
):
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error
    entries_by_id = {e.id: e for e in encounter.encounter_monsters}
    for item in body:
        entry = entries_by_id.get(item.id)
        if entry is None:
            return _mf_error(400, "ENTRY_NOT_FOUND", f"Entry {item.id!r} not found on this encounter")
        entry.sort_order = item.sort_order
    db.commit()
    encounter, error = _get_encounter_or_404(encounter_id, db)
    return EntryWriteOut(entry=None, tally=compute_encounter_tally(encounter, db))


@router.post("/encounters/{encounter_id}/entries", response_model=EntryWriteOut, status_code=201)
def create_encounter_entry(encounter_id: str, body: EncounterEntryIn, db: Session = Depends(get_db)):
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error

    if body.monster_stat_block_id:
        monster = db.query(MonsterStatBlock).filter(
            MonsterStatBlock.id == body.monster_stat_block_id
        ).first()
        if not monster:
            return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {body.monster_stat_block_id!r} not found")
    else:
        monster, build_error = _build_monster_from_create(body.inline_monster, db, is_saved_template=False)
        if build_error:
            return build_error
        db.add(monster)
        db.flush()

    max_sort = max([e.sort_order for e in encounter.encounter_monsters], default=-1)
    entry = SavedEncounterMonster(
        id=str(uuid.uuid4()), saved_encounter_id=encounter_id, monster_stat_block_id=monster.id,
        count=body.count, sort_order=max_sort + 1, hp_each=body.hp_each, ac_override=body.ac_override,
        attack_bonus_override=body.attack_bonus_override, name_override=body.name_override,
        damage_override=body.damage_override, hp_locked=body.hp_locked, notes=body.notes,
    )
    db.add(entry)
    db.commit()
    encounter, error = _get_encounter_or_404(encounter_id, db)
    entry_out = SavedEncounterMonsterOut.model_validate(
        next(e for e in encounter.encounter_monsters if e.id == entry.id), from_attributes=True
    )
    return EntryWriteOut(entry=entry_out, tally=compute_encounter_tally(encounter, db))


@router.put("/encounters/{encounter_id}/entries/{entry_id}", response_model=EntryWriteOut)
def update_encounter_entry(
    encounter_id: str, entry_id: str, body: EncounterEntryUpdateIn, db: Session = Depends(get_db)
):
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error
    entry, error = _get_entry_or_404(encounter_id, entry_id, db)
    if error:
        return error
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(entry, field, value)
    db.commit()
    encounter, error = _get_encounter_or_404(encounter_id, db)
    entry_out = SavedEncounterMonsterOut.model_validate(
        next(e for e in encounter.encounter_monsters if e.id == entry_id), from_attributes=True
    )
    return EntryWriteOut(entry=entry_out, tally=compute_encounter_tally(encounter, db))


@router.post("/encounters/{encounter_id}/entries/{entry_id}/fork", response_model=EntryWriteOut, status_code=201)
def fork_encounter_entry_monster(encounter_id: str, entry_id: str, db: Session = Depends(get_db)):
    """Duplicate this entry's monster as a combat-local monster and relink the
    entry to the copy, leaving the original (library or not) untouched --
    "Duplicate as new monster" for one-off tweaks (Combat Planner rework
    Task 4.6)."""
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error
    entry, error = _get_entry_or_404(encounter_id, entry_id, db)
    if error:
        return error

    old_monster = entry.monster_stat_block
    copy = copy_monster_stat_block(
        old_monster, db, name=f"{old_monster.name} (combat copy)", is_saved_template=False,
    )
    entry.monster_stat_block_id = copy.id
    db.flush()
    if not old_monster.is_saved_template:
        db.query(MonsterStatBlock).filter(MonsterStatBlock.id == old_monster.id).delete()
    db.commit()
    encounter, error = _get_encounter_or_404(encounter_id, db)
    entry_out = SavedEncounterMonsterOut.model_validate(
        next(e for e in encounter.encounter_monsters if e.id == entry_id), from_attributes=True
    )
    return EntryWriteOut(entry=entry_out, tally=compute_encounter_tally(encounter, db))


@router.delete("/encounters/{encounter_id}/entries/{entry_id}", response_model=EntryWriteOut)
def delete_encounter_entry(encounter_id: str, entry_id: str, db: Session = Depends(get_db)):
    encounter, error = _get_encounter_or_404(encounter_id, db)
    if error:
        return error
    entry, error = _get_entry_or_404(encounter_id, entry_id, db)
    if error:
        return error
    monster = entry.monster_stat_block
    db.delete(entry)
    db.flush()
    if not monster.is_saved_template:
        db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster.id).delete()
    db.commit()
    encounter, error = _get_encounter_or_404(encounter_id, db)
    return EntryWriteOut(entry=None, tally=compute_encounter_tally(encounter, db))


# ── Quickstart (Combat Planner rework Task 3.3) ───────────────────────────────

@router.post("/quickstart", response_model=DraftPlannedCombat)
def quickstart(body: QuickstartIn, db: Session = Depends(get_db)):
    party_override = (
        PartySnapshot(**body.party_override.model_dump()) if body.party_override is not None else None
    )
    request = QuickstartRequest(
        template_id=body.template_id, campaign_id=body.campaign_id, gm_profile_id=body.gm_profile_id,
        preset_id=body.preset_id, preset=body.preset, slot_overrides=body.slot_overrides,
        party_override=party_override,
    )
    try:
        return build_quickstart_draft_for_request(request, db)
    except ValueError as exc:
        return _mf_error(400, "INVALID_INPUT", str(exc))


# ── Name suggestions (Combat Planner rework Task 3.3; model from Task 1.5) ───

@router.get("/name-suggestions", response_model=list[NameSuggestionOut])
def list_name_suggestions(
    kind: Literal["monster", "damage_source"] = Query(...),
    q: str | None = Query(None),
    gm_profile_id: str | None = Query(None),
    db: Session = Depends(get_db),
):
    query = db.query(NameSuggestion).filter(NameSuggestion.kind == kind)
    if gm_profile_id:
        query = query.filter(
            (NameSuggestion.gm_profile_id.is_(None)) | (NameSuggestion.gm_profile_id == gm_profile_id)
        )
    else:
        query = query.filter(NameSuggestion.gm_profile_id.is_(None))
    rows = query.order_by(NameSuggestion.name).all()
    if q:
        q_lower = q.lower()
        rows = [r for r in rows if q_lower in r.name.lower()]
    return rows


@router.post("/name-suggestions", response_model=NameSuggestionOut, status_code=201)
def create_name_suggestion(body: NameSuggestionCreate, db: Session = Depends(get_db)):
    suggestion = NameSuggestion(
        id=str(uuid.uuid4()), kind=body.kind, name=body.name, gm_profile_id=body.gm_profile_id,
        tags=body.tags or None, is_custom=True,
    )
    db.add(suggestion)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return _mf_error(409, "NAME_SUGGESTION_CONFLICT",
                         f"{body.name!r} already exists for this kind and profile")
    db.refresh(suggestion)
    return suggestion


@router.delete("/name-suggestions/{suggestion_id}", status_code=204)
def delete_name_suggestion(suggestion_id: str, db: Session = Depends(get_db)):
    suggestion = db.query(NameSuggestion).filter(NameSuggestion.id == suggestion_id).first()
    if not suggestion:
        return _mf_error(404, "NAME_SUGGESTION_NOT_FOUND", f"Name suggestion {suggestion_id!r} not found")
    if not suggestion.is_custom:
        return _mf_error(400, "NOT_CUSTOM", "Only custom name suggestions can be deleted")
    db.delete(suggestion)
    db.commit()
    return Response(status_code=204)


# ── Persistence: Monster Templates ────────────────────────────────────────────

@router.post("/monsters/templates", response_model=MonsterStatBlockOut, status_code=201)
def save_monster_template(body: SaveMonsterTemplateIn, db: Session = Depends(get_db)):
    monster  = body.monster
    role     = db.query(CombatRoleArchetype).filter(CombatRoleArchetype.name == monster.combat_role_name).first()
    creature = db.query(CreatureArchetype).filter(CreatureArchetype.name == monster.creature_archetype_name).first()

    if not role:
        return _mf_error(400, "ROLE_NOT_FOUND",
                         f"Combat role {monster.combat_role_name!r} not found in database")

    stat_block = _build_stat_block(
        name=body.name,
        monster=monster,
        party_avg_level=body.party_avg_level,
        combat_role_id=role.id,
        creature_archetype_id=creature.id if creature else None,
        creature_orm=creature,
        gm_profile_id=None,
        is_template=True,
    )
    db.add(stat_block)
    db.commit()
    db.refresh(stat_block)
    return stat_block


@router.get("/monsters/templates", response_model=PagedTemplatesOut)
def list_monster_templates(
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> PagedTemplatesOut:
    offset = (page - 1) * per_page
    q      = db.query(MonsterStatBlock).filter(MonsterStatBlock.is_saved_template == True)  # noqa: E712
    total  = q.count()
    rows   = q.order_by(MonsterStatBlock.created_at.desc()).offset(offset).limit(per_page).all()
    return PagedTemplatesOut(
        items=[MonsterStatBlockOut.model_validate(r) for r in rows],
        total=total,
        page=page,
        per_page=per_page,
    )


@router.get("/monsters/templates/{template_id}", response_model=MonsterStatBlockOut)
def get_monster_template(template_id: str, db: Session = Depends(get_db)):
    template = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == template_id).first()
    if not template:
        return _mf_error(404, "TEMPLATE_NOT_FOUND", f"Template {template_id!r} not found")
    return template


@router.delete("/monsters/templates/{template_id}", status_code=204)
def delete_monster_template(template_id: str, db: Session = Depends(get_db)) -> Response:
    template = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == template_id).first()
    if not template:
        return _mf_error(404, "TEMPLATE_NOT_FOUND", f"Template {template_id!r} not found")
    if not template.is_saved_template:
        return _mf_error(400, "NOT_A_TEMPLATE",
                         f"Stat block {template_id!r} is not a saved template and cannot be deleted here.")

    db.delete(template)
    db.commit()
    return Response(status_code=204)


# ── Monster Library (Combat Planner rework Task 3.2) ──────────────────────────

_CUSTOM_ROLE_NAME = "Custom"


def _get_or_create_custom_role(db: Session) -> CombatRoleArchetype:
    """Placeholder role for a library monster created without picking a combat
    role. combat_role_archetype_id is NOT NULL (every budget/auto-turn
    calculator assumes a real role exists), so "role optional" is satisfied by
    attaching this shared placeholder rather than loosening that constraint.
    """
    role = db.query(CombatRoleArchetype).filter(CombatRoleArchetype.name == _CUSTOM_ROLE_NAME).first()
    if role:
        return role
    role = CombatRoleArchetype(
        id=str(uuid.uuid4()), name=_CUSTOM_ROLE_NAME, action_weight=1.0,
        hp_share_tier="medium", ac_profile="medium", damage_profile="medium",
    )
    db.add(role)
    db.flush()
    return role


def _primary_standard_turn(monster_id: str, db: Session) -> CharacterCombatTurn | None:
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


def _turn_entries_grouped(turn: CharacterCombatTurn) -> list[DerivedActionTurnEntry]:
    grouped: dict[str, int] = {}
    order: list[str] = []
    for li in sorted(turn.line_items, key=lambda li: (li.sort_order, li.id)):
        name = li.entry_name
        if name not in grouped:
            grouped[name] = 0
            order.append(name)
        grouped[name] += li.quantity
    return [DerivedActionTurnEntry(name=n, quantity=grouped[n]) for n in order]


def _derived_action_sources(monster: MonsterStatBlock) -> list[DerivedActionSource]:
    sources = sorted(monster.damage_sources, key=lambda s: (s.sort_order, s.id))
    return [
        DerivedActionSource(
            name=s.name, kind=s.kind, range_text=s.range_text, attack_bonus=s.attack_bonus,
            save_dc=s.save_dc, save_ability=s.save_ability, damage_type=s.damage_type,
            average_damage=s.average_damage, dice_notation=s.dice_notation,
        )
        for s in sources
    ]


def _monster_library_detail(monster: MonsterStatBlock, db: Session) -> MonsterLibraryDetailOut:
    primary_turn = _primary_standard_turn(monster.id, db)
    turn_summary = get_turn_summary(primary_turn.id, db) if primary_turn else None
    turn_entries = _turn_entries_grouped(primary_turn) if primary_turn else []
    actions_text = build_derived_actions_text(
        monster_name=monster.name,
        monster_attack_bonus=monster.attack_bonus,
        damage_sources=_derived_action_sources(monster),
        primary_turn_entries=turn_entries,
    )
    damage_sources = sorted(monster.damage_sources, key=lambda s: (s.sort_order, s.id))
    base = MonsterStatBlockOut.model_validate(monster)
    base.damage_per_round = turn_summary.turn_total if turn_summary else None
    return MonsterLibraryDetailOut(
        **base.model_dump(),
        damage_sources=[DamageSourceRead.model_validate(s) for s in damage_sources],
        primary_turn=turn_summary,
        derived_actions_text=actions_text,
    )


def _library_usage(monster_id: str, db: Session) -> list[dict]:
    encounters = (
        db.query(SavedEncounter)
        .join(SavedEncounterMonster, SavedEncounterMonster.saved_encounter_id == SavedEncounter.id)
        .filter(SavedEncounterMonster.monster_stat_block_id == monster_id)
        .distinct()
        .all()
    )
    return [{"encounter_id": e.id, "name": e.name} for e in encounters]


def _apply_library_fields(monster: MonsterStatBlock, body: MonsterLibraryCreate | MonsterLibraryUpdate) -> None:
    is_update = isinstance(body, MonsterLibraryUpdate)
    data = body.model_dump(exclude_unset=is_update, exclude={"legendary_actions", "lair_actions"})
    if "tags" in data and data["tags"] is not None:
        data["tags"] = [normalize_tag(t) for t in data["tags"]]
    for field, value in data.items():
        setattr(monster, field, value)

    if not is_update or "legendary_actions" in body.model_fields_set:
        actions = body.legendary_actions or []
        monster.legendary_actions = [a.model_dump() for a in actions] or None
        monster.has_legendary_actions = bool(actions)
    if not is_update or "lair_actions" in body.model_fields_set:
        actions = body.lair_actions or []
        monster.lair_actions = [a.model_dump() for a in actions] or None
        monster.has_lair_actions = bool(actions)


@router.get("/monsters", response_model=PagedTemplatesOut)
def list_library_monsters(
    q: str | None = Query(None),
    tag: str | None = Query(None),
    include_local: bool = Query(False),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> PagedTemplatesOut:
    query = db.query(MonsterStatBlock)
    if not include_local:
        query = query.filter(MonsterStatBlock.is_saved_template == True)  # noqa: E712
    if q:
        query = query.filter(MonsterStatBlock.name.ilike(f"%{q}%"))
    monsters = query.order_by(MonsterStatBlock.name).all()

    if tag:
        tag_norm = normalize_tag(tag)
        monsters = [m for m in monsters if m.tags and tag_norm in m.tags]

    total = len(monsters)
    offset = (page - 1) * per_page
    page_items = monsters[offset:offset + per_page]

    items = []
    for m in page_items:
        out = MonsterStatBlockOut.model_validate(m)
        primary_turn = _primary_standard_turn(m.id, db)
        out.damage_per_round = get_turn_summary(primary_turn.id, db).turn_total if primary_turn else None
        items.append(out)

    return PagedTemplatesOut(items=items, total=total, page=page, per_page=per_page)


def _build_monster_from_create(
    body: MonsterLibraryCreate, db: Session, *, is_saved_template: bool
) -> tuple[MonsterStatBlock | None, JSONResponse | None]:
    """Shared by the library create endpoint (Task 3.2) and planned-combat
    inline entry creation (Task 3.3) -- same flat-create field set either way,
    differing only in is_saved_template."""
    role_id = body.combat_role_archetype_id
    if role_id:
        if not db.query(CombatRoleArchetype).filter(CombatRoleArchetype.id == role_id).first():
            return None, _mf_error(404, "ROLE_NOT_FOUND", f"Combat role {role_id!r} not found")
    else:
        role_id = _get_or_create_custom_role(db).id

    if body.creature_archetype_id and not db.query(CreatureArchetype).filter(
        CreatureArchetype.id == body.creature_archetype_id
    ).first():
        return None, _mf_error(404, "CREATURE_ARCHETYPE_NOT_FOUND",
                               f"Creature archetype {body.creature_archetype_id!r} not found")

    monster = MonsterStatBlock(
        id=str(uuid.uuid4()), combat_role_archetype_id=role_id,
        is_saved_template=is_saved_template, origin="manual",
    )
    _apply_library_fields(monster, body)
    monster.combat_role_archetype_id = role_id  # _apply_library_fields may have overwritten it with None
    return monster, None


@router.post("/monsters", response_model=MonsterLibraryDetailOut, status_code=201)
def create_library_monster(body: MonsterLibraryCreate, db: Session = Depends(get_db)):
    monster, error = _build_monster_from_create(body, db, is_saved_template=True)
    if error:
        return error
    db.add(monster)
    db.commit()
    db.refresh(monster)
    return _monster_library_detail(monster, db)


@router.get("/monsters/{monster_id}", response_model=MonsterLibraryDetailOut)
def get_library_monster(monster_id: str, db: Session = Depends(get_db)):
    monster = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_id).first()
    if not monster:
        return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {monster_id!r} not found")
    return _monster_library_detail(monster, db)


@router.put("/monsters/{monster_id}", response_model=MonsterLibraryDetailOut)
def update_library_monster(monster_id: str, body: MonsterLibraryUpdate, db: Session = Depends(get_db)):
    monster = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_id).first()
    if not monster:
        return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {monster_id!r} not found")

    if body.combat_role_archetype_id is not None and not db.query(CombatRoleArchetype).filter(
        CombatRoleArchetype.id == body.combat_role_archetype_id
    ).first():
        return _mf_error(404, "ROLE_NOT_FOUND", f"Combat role {body.combat_role_archetype_id!r} not found")
    if body.creature_archetype_id is not None and not db.query(CreatureArchetype).filter(
        CreatureArchetype.id == body.creature_archetype_id
    ).first():
        return _mf_error(404, "CREATURE_ARCHETYPE_NOT_FOUND",
                         f"Creature archetype {body.creature_archetype_id!r} not found")

    _apply_library_fields(monster, body)
    db.commit()
    db.refresh(monster)
    return _monster_library_detail(monster, db)


@router.delete("/monsters/{monster_id}")
def delete_library_monster(monster_id: str, db: Session = Depends(get_db)):
    monster = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_id).first()
    if not monster:
        return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {monster_id!r} not found")
    usage = _library_usage(monster_id, db)
    if usage:
        return JSONResponse(
            status_code=409,
            content={
                "error": "MONSTER_IN_USE",
                "detail": "Monster is referenced by a planned combat",
                "usage": usage,
            },
        )
    db.delete(monster)
    db.commit()
    return {"deleted": True, "id": monster_id}


@router.post("/monsters/{monster_id}/duplicate", response_model=MonsterLibraryDetailOut, status_code=201)
def duplicate_library_monster(monster_id: str, db: Session = Depends(get_db)):
    monster = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_id).first()
    if not monster:
        return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {monster_id!r} not found")

    copy = copy_monster_stat_block(monster, db, name=f"{monster.name} (copy)")
    db.commit()
    db.refresh(copy)
    return _monster_library_detail(copy, db)


@router.post("/monsters/{monster_id}/save-to-library", response_model=MonsterLibraryDetailOut)
def save_monster_to_library(monster_id: str, db: Session = Depends(get_db)):
    monster = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_id).first()
    if not monster:
        return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {monster_id!r} not found")
    monster.is_saved_template = True
    db.commit()
    db.refresh(monster)
    return _monster_library_detail(monster, db)


_ALLOWED_MONSTER_IMAGE_TYPES = {"image/jpeg", "image/png", "image/gif", "image/webp"}
_MAX_MONSTER_IMAGE_BYTES = 10 * 1024 * 1024


@router.post("/monsters/{monster_id}/image")
async def upload_monster_image(
    monster_id: str, file: UploadFile = File(...), db: Session = Depends(get_db)
):
    """Upload using the same r2 mechanism as the generic /images router, but as
    a single call that also sets the monster's image_url (no separate PUT)."""
    monster = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_id).first()
    if not monster:
        return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {monster_id!r} not found")
    if file.content_type not in _ALLOWED_MONSTER_IMAGE_TYPES:
        return _mf_error(415, "UNSUPPORTED_IMAGE_TYPE", "Only JPEG, PNG, GIF, and WebP images are accepted.")
    data = await file.read()
    if len(data) > _MAX_MONSTER_IMAGE_BYTES:
        return _mf_error(413, "IMAGE_TOO_LARGE", "File must be 10 MB or smaller.")
    try:
        object_key = r2.upload_file(data, file.filename or "upload", file.content_type, "monsters")
    except Exception as exc:
        return _mf_error(502, "IMAGE_UPLOAD_FAILED", f"Storage upload failed: {exc}")
    public_base = os.environ.get("R2_PUBLIC_URL", "").rstrip("/")
    monster.image_url = f"{public_base}/{object_key}"
    db.commit()
    return {"image_url": monster.image_url}


# ── Monster damage sources (Combat Planner rework Task 3.1) ──────────────────

def _get_monster_damage_source_or_404(monster_id: str, source_id: int, db: Session):
    source = db.query(DamageSource).filter(
        DamageSource.id == source_id,
        DamageSource.monster_stat_block_id == monster_id,
    ).first()
    if not source:
        return None, _mf_error(404, "DAMAGE_SOURCE_NOT_FOUND", f"Damage source {source_id!r} not found")
    return source, None


def _unique_monster_copy_name(base_name: str, monster_id: str, db: Session) -> str:
    candidate = f"{base_name} (copy)"
    n = 2
    while db.query(DamageSource).filter(
        DamageSource.monster_stat_block_id == monster_id, DamageSource.name == candidate
    ).first():
        candidate = f"{base_name} (copy {n})"
        n += 1
    return candidate


def _monster_damage_source_usage(source_id: int, monster_id: str, db: Session) -> DamageSourceUsageOut:
    items = (
        db.query(CharacterCombatTurnLineItem)
        .options(selectinload(CharacterCombatTurnLineItem.turn))
        .filter(CharacterCombatTurnLineItem.damage_source_id == source_id)
        .all()
    )
    turns = [
        DamageSourceUsageTurn(
            turn_id=li.turn.id, turn_name=li.turn.name, turn_type=li.turn.turn_type, quantity=li.quantity,
        )
        for li in items
    ]
    encounters = (
        db.query(SavedEncounter)
        .join(SavedEncounterMonster, SavedEncounterMonster.saved_encounter_id == SavedEncounter.id)
        .filter(SavedEncounterMonster.monster_stat_block_id == monster_id)
        .distinct()
        .all()
    )
    saved_encounters = [DamageSourceUsageEncounter(encounter_id=e.id, name=e.name) for e in encounters]
    return DamageSourceUsageOut(turns=turns, saved_encounters=saved_encounters)


@router.get("/monsters/{monster_id}/damage-sources", response_model=list[DamageSourceRead])
def list_monster_damage_sources(monster_id: str, db: Session = Depends(get_db)):
    if not db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_id).first():
        return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {monster_id!r} not found")
    sources = (
        db.query(DamageSource)
        .filter(DamageSource.monster_stat_block_id == monster_id)
        .order_by(DamageSource.sort_order, DamageSource.id)
        .all()
    )
    return [DamageSourceRead.model_validate(s) for s in sources]


@router.post("/monsters/{monster_id}/damage-sources", response_model=DamageSourceRead, status_code=201)
def create_monster_damage_source(monster_id: str, body: DamageSourceCreate, db: Session = Depends(get_db)):
    monster = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_id).first()
    if not monster:
        return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {monster_id!r} not found")
    source = DamageSource(monster_stat_block_id=monster_id, **body.model_dump())
    db.add(source)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return _mf_error(409, "DAMAGE_SOURCE_NAME_CONFLICT",
                         f"A damage source named {body.name!r} already exists for this monster")
    db.refresh(source)
    return DamageSourceRead.model_validate(source)


@router.put("/monsters/{monster_id}/damage-sources/{source_id}", response_model=DamageSourceRead)
def update_monster_damage_source(
    monster_id: str, source_id: int, body: DamageSourceUpdate, db: Session = Depends(get_db)
):
    source, error = _get_monster_damage_source_or_404(monster_id, source_id, db)
    if error:
        return error
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(source, field, value)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return _mf_error(409, "DAMAGE_SOURCE_NAME_CONFLICT",
                         f"A damage source named {source.name!r} already exists for this monster")
    db.refresh(source)
    return DamageSourceRead.model_validate(source)


@router.delete("/monsters/{monster_id}/damage-sources/{source_id}")
def delete_monster_damage_source(
    monster_id: str, source_id: int, remove_from_turns: bool = False, db: Session = Depends(get_db)
):
    source, error = _get_monster_damage_source_or_404(monster_id, source_id, db)
    if error:
        return error
    usage = _monster_damage_source_usage(source_id, monster_id, db)
    if usage.turns and not remove_from_turns:
        return JSONResponse(
            status_code=409,
            content={"error": "DAMAGE_SOURCE_IN_USE", "detail": "Damage source is in use", "usage": usage.model_dump()},
        )
    if usage.turns:
        db.query(CharacterCombatTurnLineItem).filter(
            CharacterCombatTurnLineItem.damage_source_id == source_id
        ).delete(synchronize_session=False)
    db.delete(source)
    db.commit()
    return {"deleted": True, "id": source_id}


@router.post("/monsters/{monster_id}/damage-sources/{source_id}/duplicate",
             response_model=DamageSourceRead, status_code=201)
def duplicate_monster_damage_source(monster_id: str, source_id: int, db: Session = Depends(get_db)):
    source, error = _get_monster_damage_source_or_404(monster_id, source_id, db)
    if error:
        return error
    copy = DamageSource(
        monster_stat_block_id=monster_id,
        name=_unique_monster_copy_name(source.name, monster_id, db),
        kind=source.kind,
        usage_type=source.usage_type,
        damage_dice_count=source.damage_dice_count,
        damage_die_size=source.damage_die_size,
        flat_modifier=source.flat_modifier,
        average_override=source.average_override,
        damage_type=source.damage_type,
        range_text=source.range_text,
        attack_bonus=source.attack_bonus,
        save_dc=source.save_dc,
        save_ability=source.save_ability,
        notes=source.notes,
        sort_order=source.sort_order,
    )
    db.add(copy)
    db.commit()
    db.refresh(copy)
    return DamageSourceRead.model_validate(copy)


@router.get("/monsters/{monster_id}/damage-sources/{source_id}/usage", response_model=DamageSourceUsageOut)
def get_monster_damage_source_usage(monster_id: str, source_id: int, db: Session = Depends(get_db)):
    source, error = _get_monster_damage_source_or_404(monster_id, source_id, db)
    if error:
        return error
    return _monster_damage_source_usage(source_id, monster_id, db)


# ── Monster turns and line items (Combat Planner rework Task 3.1) ────────────

def _get_monster_turn_or_404(turn_id: int, monster_id: str, db: Session):
    turn = db.query(CharacterCombatTurn).filter(
        CharacterCombatTurn.id == turn_id,
        CharacterCombatTurn.monster_stat_block_id == monster_id,
    ).first()
    if not turn:
        return None, _mf_error(404, "TURN_NOT_FOUND", f"Turn {turn_id!r} not found")
    return turn, None


def _reload_monster_line_item(item_id: int, db: Session) -> TurnLineItemSummary:
    li = (
        db.query(CharacterCombatTurnLineItem)
        .options(selectinload(CharacterCombatTurnLineItem.damage_source))
        .filter(CharacterCombatTurnLineItem.id == item_id)
        .first()
    )
    return TurnLineItemSummary(
        id=li.id, damage_source_id=li.damage_source_id, name=li.entry_name,
        dice_notation=li.entry_dice_notation, average_damage=li.entry_average, quantity=li.quantity,
        is_bonus_action=li.is_bonus_action, notes=li.notes, sort_order=li.sort_order,
    )


# Reorder routes registered before the parameterized /{turn_id} routes --
# same routing-collision avoidance as combat.py's identical pattern.

@router.put("/monsters/{monster_id}/turns/reorder")
def reorder_monster_turns(monster_id: str, body: list[ReorderItem], db: Session = Depends(get_db)):
    if not db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_id).first():
        return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {monster_id!r} not found")
    updated = 0
    for item in body:
        rows = db.query(CharacterCombatTurn).filter(
            CharacterCombatTurn.id == item.id,
            CharacterCombatTurn.monster_stat_block_id == monster_id,
        ).update({"sort_order": item.sort_order}, synchronize_session=False)
        updated += rows
    db.commit()
    return {"updated": updated}


@router.get("/monsters/{monster_id}/turns", response_model=list[CharacterTurnSummary])
def get_monster_turns(monster_id: str, db: Session = Depends(get_db)):
    if not db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_id).first():
        return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {monster_id!r} not found")
    turns = (
        db.query(CharacterCombatTurn)
        .options(selectinload(CharacterCombatTurn.line_items))
        .filter(CharacterCombatTurn.monster_stat_block_id == monster_id)
        .order_by(CharacterCombatTurn.sort_order, CharacterCombatTurn.id)
        .all()
    )
    return [get_turn_summary(t.id, db) for t in turns]


@router.post("/monsters/{monster_id}/turns", response_model=CharacterTurnSummary, status_code=201)
def create_monster_turn(monster_id: str, body: TurnIn, db: Session = Depends(get_db)):
    monster = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_id).first()
    if not monster:
        return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {monster_id!r} not found")
    turn = CharacterCombatTurn(
        monster_stat_block_id=monster_id,
        name=body.name,
        turn_type=body.turn_type,
        is_primary=body.is_primary,
        notes=body.notes,
        sort_order=body.sort_order,
    )
    db.add(turn)
    db.flush()
    if body.is_primary:
        enforce_primary_turn(
            db, character_id=None, monster_stat_block_id=monster_id,
            turn_type=body.turn_type, exclude_turn_id=turn.id,
        )
    db.commit()
    return get_turn_summary(turn.id, db)


@router.put("/monsters/{monster_id}/turns/{turn_id}", response_model=CharacterTurnSummary)
def update_monster_turn(monster_id: str, turn_id: int, body: TurnIn, db: Session = Depends(get_db)):
    turn, error = _get_monster_turn_or_404(turn_id, monster_id, db)
    if error:
        return error
    turn.name       = body.name
    turn.turn_type  = body.turn_type
    turn.is_primary = body.is_primary
    turn.notes      = body.notes
    turn.sort_order = body.sort_order
    if body.is_primary:
        enforce_primary_turn(
            db, character_id=None, monster_stat_block_id=monster_id,
            turn_type=body.turn_type, exclude_turn_id=turn.id,
        )
    db.commit()
    return get_turn_summary(turn.id, db)


@router.delete("/monsters/{monster_id}/turns/{turn_id}")
def delete_monster_turn(monster_id: str, turn_id: int, db: Session = Depends(get_db)):
    turn, error = _get_monster_turn_or_404(turn_id, monster_id, db)
    if error:
        return error
    db.delete(turn)
    db.commit()
    return {"deleted": True, "id": turn_id}


@router.put("/monsters/{monster_id}/turns/{turn_id}/items/reorder")
def reorder_monster_line_items(monster_id: str, turn_id: int, body: list[ReorderItem], db: Session = Depends(get_db)):
    turn, error = _get_monster_turn_or_404(turn_id, monster_id, db)
    if error:
        return error
    updated = 0
    for item in body:
        rows = db.query(CharacterCombatTurnLineItem).filter(
            CharacterCombatTurnLineItem.id == item.id,
            CharacterCombatTurnLineItem.turn_id == turn_id,
        ).update({"sort_order": item.sort_order}, synchronize_session=False)
        updated += rows
    db.commit()
    return {"updated": updated}


@router.get("/monsters/{monster_id}/turns/{turn_id}/items", response_model=list[TurnLineItemSummary])
def get_monster_line_items(monster_id: str, turn_id: int, db: Session = Depends(get_db)):
    turn, error = _get_monster_turn_or_404(turn_id, monster_id, db)
    if error:
        return error
    items = (
        db.query(CharacterCombatTurnLineItem)
        .options(selectinload(CharacterCombatTurnLineItem.damage_source))
        .filter(CharacterCombatTurnLineItem.turn_id == turn_id)
        .order_by(CharacterCombatTurnLineItem.sort_order, CharacterCombatTurnLineItem.id)
        .all()
    )
    return [
        TurnLineItemSummary(
            id=li.id, damage_source_id=li.damage_source_id, name=li.entry_name,
            dice_notation=li.entry_dice_notation, average_damage=li.entry_average, quantity=li.quantity,
            is_bonus_action=li.is_bonus_action, notes=li.notes, sort_order=li.sort_order,
        )
        for li in items
    ]


@router.post("/monsters/{monster_id}/turns/{turn_id}/items", response_model=TurnLineItemSummary, status_code=201)
def create_monster_line_item(monster_id: str, turn_id: int, body: LineItemIn, db: Session = Depends(get_db)):
    turn, error = _get_monster_turn_or_404(turn_id, monster_id, db)
    if error:
        return error
    if body.damage_source_id is not None:
        source = db.query(DamageSource).filter(DamageSource.id == body.damage_source_id).first()
        if source is None:
            return _mf_error(404, "DAMAGE_SOURCE_NOT_FOUND", "Damage source not found")
        try:
            validate_line_item_owner(turn, source)
        except ValueError as exc:
            return _mf_error(400, "DAMAGE_SOURCE_WRONG_OWNER", str(exc))
    li = CharacterCombatTurnLineItem(
        turn_id=turn_id,
        damage_source_id=body.damage_source_id,
        quantity=body.quantity,
        name=body.name,
        dice_notation=body.dice_notation,
        average_damage=body.average_damage,
        is_bonus_action=body.is_bonus_action,
        notes=body.notes,
        sort_order=body.sort_order,
    )
    db.add(li)
    db.commit()
    return _reload_monster_line_item(li.id, db)


@router.put("/monsters/{monster_id}/turns/{turn_id}/items/{item_id}", response_model=TurnLineItemSummary)
def update_monster_line_item(
    monster_id: str, turn_id: int, item_id: int, body: LineItemIn, db: Session = Depends(get_db)
):
    turn, error = _get_monster_turn_or_404(turn_id, monster_id, db)
    if error:
        return error
    if body.damage_source_id is not None:
        source = db.query(DamageSource).filter(DamageSource.id == body.damage_source_id).first()
        if source is None:
            return _mf_error(404, "DAMAGE_SOURCE_NOT_FOUND", "Damage source not found")
        try:
            validate_line_item_owner(turn, source)
        except ValueError as exc:
            return _mf_error(400, "DAMAGE_SOURCE_WRONG_OWNER", str(exc))
    li = db.query(CharacterCombatTurnLineItem).filter(
        CharacterCombatTurnLineItem.id == item_id,
        CharacterCombatTurnLineItem.turn_id == turn_id,
    ).first()
    if not li:
        return _mf_error(404, "LINE_ITEM_NOT_FOUND", f"Line item {item_id!r} not found")
    li.damage_source_id = body.damage_source_id
    li.quantity        = body.quantity
    li.name            = body.name
    li.dice_notation   = body.dice_notation
    li.average_damage  = body.average_damage
    li.is_bonus_action = body.is_bonus_action
    li.notes           = body.notes
    li.sort_order      = body.sort_order
    db.commit()
    return _reload_monster_line_item(li.id, db)


@router.delete("/monsters/{monster_id}/turns/{turn_id}/items/{item_id}")
def delete_monster_line_item(monster_id: str, turn_id: int, item_id: int, db: Session = Depends(get_db)):
    turn, error = _get_monster_turn_or_404(turn_id, monster_id, db)
    if error:
        return error
    li = db.query(CharacterCombatTurnLineItem).filter(
        CharacterCombatTurnLineItem.id == item_id,
        CharacterCombatTurnLineItem.turn_id == turn_id,
    ).first()
    if not li:
        return _mf_error(404, "LINE_ITEM_NOT_FOUND", f"Line item {item_id!r} not found")
    db.delete(li)
    db.commit()
    return {"deleted": True, "id": item_id}


@router.post("/monsters/{monster_id}/turns/convert-manual", response_model=ConvertManualResult)
def convert_monster_manual_entries(monster_id: str, db: Session = Depends(get_db)):
    if not db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster_id).first():
        return _mf_error(404, "MONSTER_NOT_FOUND", f"Monster {monster_id!r} not found")
    return convert_manual_entries_for_owner(db, monster_stat_block_id=monster_id)


# ── Private helpers ───────────────────────────────────────────────────────────

def _mf_error(status: int, code: str, detail: str, warnings: list[str] | None = None) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error": code, "detail": detail, "warnings": warnings or []},
    )


def _level_tier(avg_level: int) -> int:
    if avg_level <= 4:  return 1
    if avg_level <= 10: return 2
    if avg_level <= 16: return 3
    return 4


@router.post("/export/dndbeyond", response_model=DnDBeyondExport)
def export_dndbeyond(body: ExportDnDBeyondIn) -> DnDBeyondExport:
    """Format a GeneratedMonster for pasting into D&D Beyond's homebrew creator.

    Pure computation — no database access.
    """
    return generate_dndbeyond_export(body.monster)


def _build_stat_block(
    name: str,
    monster: GeneratedMonster,
    party_avg_level: int,
    combat_role_id: str,
    creature_archetype_id: str | None,
    creature_orm: CreatureArchetype | None,
    gm_profile_id: str | None,
    is_template: bool,
) -> MonsterStatBlock:
    return MonsterStatBlock(
        id=str(uuid.uuid4()),
        name=name,
        creature_archetype_id=creature_archetype_id,
        combat_role_archetype_id=combat_role_id,
        gm_profile_id=gm_profile_id,
        is_boss=monster.is_boss,
        level_tier=_level_tier(party_avg_level),
        hp=monster.stats.hp,
        ac=monster.stats.ac,
        attack_bonus=monster.stats.attack_bonus,
        save_dc=monster.stats.save_dc,
        speed=monster.stats.speed,
        str_score=monster.stats.str_score,
        dex_score=monster.stats.dex_score,
        con_score=monster.stats.con_score,
        int_score=monster.stats.int_score,
        wis_score=monster.stats.wis_score,
        cha_score=monster.stats.cha_score,
        damage_immunities=creature_orm.damage_immunities if creature_orm else None,
        damage_resistances=creature_orm.damage_resistances if creature_orm else None,
        condition_immunities=creature_orm.condition_immunities if creature_orm else None,
        has_legendary_actions=len(monster.abilities.legendary_actions) > 0,
        legendary_action_count=monster.stats.legendary_action_count,
        has_lair_actions=len(monster.abilities.lair_actions) > 0,
        actions=[a.model_dump() for a in monster.abilities.standard_actions],
        legendary_actions=[a.model_dump() for a in monster.abilities.legendary_actions],
        lair_actions=[a.model_dump() for a in monster.abilities.lair_actions],
        is_saved_template=is_template,
    )
