"""Service layer for planned combats (Combat Planner rework Task 3.3).

Wires the pure calculators (Task 1.3's resolve_monster, Task 2.2's budget
tally, Task 2.3's quickstart draft) to the database. This is the only place
in this pipeline that touches the DB for planned-combat concerns.
"""
from __future__ import annotations

import math
import uuid

from typing import Literal

from sqlalchemy.orm import Session as DBSession, selectinload

from ...models import (
    CharacterCombatTurn,
    CombatDifficultyPreset,
    EncounterTemplate,
    EncounterTemplateSlot,
    GMProfile,
    SavedEncounter,
    SavedEncounterMonster,
)
from ...monster_factory_schemas import (
    ActionEconomySettingsIn,
    LethalitySettingsIn,
    MinionSettingsIn,
    WarningSettingsIn,
)
from ...rule_system_helpers import get_campaign_rule_system
from ...rule_systems.loader import get_rule_system
from ..calculators.budget import (
    AllocationEntry,
    BudgetResult,
    BudgetSettings,
    ModelAdjustments,
    PartySnapshot,
    TallyResult,
    compute_budget,
    compute_tally,
    distribute_remainder as _distribute_remainder_pure,
)
from ..calculators.encounter_orchestrator import _load_flavors, _load_profile
from ..calculators.kill_order import KillOrderRoundResult, KillOrderStrategy, simulate_kill_order
from ..calculators.monster_stats import GmSettingsInput
from ..calculators.party_profile import proficiency_bonus_for_level
from ..calculators.quickstart import (
    DraftPlannedCombat,
    PresetInput,
    SlotOverride,
    TemplateInput,
    TemplateSlotInput,
    build_quickstart_draft,
)
from ..calculators.resolve_monster import ResolvedMonster
from ..export.vtt import (
    VttBudgetSummary,
    VttCombat,
    VttExportPayload,
    VttImageRef,
    VttMonster,
    fetch_image_bytes,
    hash_image_bytes,
    image_filename,
)
from .character_combat_service import get_campaign_party_summary, resolve_monster_primary_turn
from .monster_copy_service import copy_monster_stat_block
from .saved_encounter_service import resolve_saved_encounter_monster

ENCOUNTER_LOAD = [
    selectinload(SavedEncounter.encounter_monsters)
    .selectinload(SavedEncounterMonster.monster_stat_block)
]


# ── Resolution and tally ──────────────────────────────────────────────────────

def resolve_encounter_entries(encounter: SavedEncounter, db: DBSession) -> dict[str, ResolvedMonster]:
    """Entry id -> ResolvedMonster, for every entry on the encounter."""
    return {e.id: resolve_saved_encounter_monster(e, db) for e in encounter.encounter_monsters}


def _party_snapshot_from_encounter(encounter: SavedEncounter) -> PartySnapshot:
    return PartySnapshot(
        party_size=encounter.party_size,
        total_hp=encounter.party_total_hp,
        lowest_hp=encounter.party_lowest_hp,
        avg_ac=encounter.party_avg_ac,
        avg_attack_bonus=encounter.party_avg_attack_bonus,
        party_nova=encounter.party_nova_damage,
        party_sustained=encounter.party_sustained_damage,
    )


def _budget_settings_from_encounter(encounter: SavedEncounter, db: DBSession) -> BudgetSettings:
    """tolerance_pct comes from the linked GM profile's warning settings when
    one is still linked, else the calculator's own 10% default."""
    tolerance_pct = 10.0
    if encounter.gm_profile_id:
        profile = (
            db.query(GMProfile)
            .options(selectinload(GMProfile.warnings))
            .filter(GMProfile.id == encounter.gm_profile_id)
            .first()
        )
        if profile is not None:
            tolerance_pct = profile.warnings.budget_tolerance_pct
    return BudgetSettings(
        nova_rounds=float(encounter.nova_rounds),
        sustained_rounds=float(encounter.sustained_rounds),
        tpk_rounds=float(encounter.tpk_rounds),
        target_player_hit_pct=encounter.target_player_hit_pct,
        target_monster_hit_pct=encounter.target_monster_hit_pct,
        tolerance_pct=tolerance_pct,
    )


def _model_adjustments_from_encounter(encounter: SavedEncounter) -> ModelAdjustments | None:
    if not encounter.model_adjustments:
        return None
    return ModelAdjustments.model_validate(encounter.model_adjustments)


def _allocation_entries(
    encounter: SavedEncounter, resolved: dict[str, ResolvedMonster]
) -> list[AllocationEntry]:
    return [
        AllocationEntry(
            entry_id=e.id,
            count=e.count,
            hp_each=int(resolved[e.id].hp_each.value),
            hp_locked=e.hp_locked,
            damage_per_round_each=float(resolved[e.id].damage_per_round.value),
        )
        for e in encounter.encounter_monsters
    ]


def compute_encounter_tally(
    encounter: SavedEncounter,
    db: DBSession,
    resolved: dict[str, ResolvedMonster] | None = None,
) -> TallyResult:
    resolved = resolved if resolved is not None else resolve_encounter_entries(encounter, db)
    return compute_tally(
        _party_snapshot_from_encounter(encounter),
        _budget_settings_from_encounter(encounter, db),
        _allocation_entries(encounter, resolved),
        _model_adjustments_from_encounter(encounter),
    )


def compute_encounter_budget(encounter: SavedEncounter, db: DBSession) -> BudgetResult:
    """The budget ceiling itself (hp_budget, damage_budget_per_round), as
    opposed to compute_encounter_tally's allocated/pct/band view of it."""
    return compute_budget(
        _party_snapshot_from_encounter(encounter),
        _budget_settings_from_encounter(encounter, db),
        _model_adjustments_from_encounter(encounter),
    )


# ── Kill-Order Curve (Combat Planner rework Task 6.1, optional) ──────────────

_KILL_ORDER_STRATEGIES: tuple[KillOrderStrategy, ...] = ("highest_damage_per_hp", "lowest_hp", "highest_hp")


def compute_encounter_kill_order(
    encounter: SavedEncounter, db: DBSession,
) -> dict[KillOrderStrategy, list[KillOrderRoundResult]]:
    """All three strategies' round-by-round curves for one encounter, so the
    UI can compare them without three round trips. Uses the same resolved
    entries and party snapshot the budget tally already uses."""
    resolved = resolve_encounter_entries(encounter, db)
    entries = _allocation_entries(encounter, resolved)
    party = _party_snapshot_from_encounter(encounter)
    nova_rounds = float(encounter.nova_rounds)
    return {
        strategy: simulate_kill_order(entries, party.party_nova, party.party_sustained, nova_rounds, strategy)
        for strategy in _KILL_ORDER_STRATEGIES
    }


# ── VTT export (Combat Planner rework Task 5.3) ───────────────────────────────

def build_vtt_export(
    encounter: SavedEncounter, db: DBSession, *, include_notes: bool = False,
) -> tuple[VttExportPayload, dict[str, bytes]]:
    """The versioned VTT export payload for one planned combat, plus a
    filename -> bytes map of any monster images successfully fetched (for
    bundling into a zip; the JSON alone is returned as-is for the plain
    download). Party data is never included. combat.notes (the DM's own
    planning notes) is omitted unless include_notes is set -- each monster's
    own notes field is flavor text for the token and is always included."""
    resolved = resolve_encounter_entries(encounter, db)
    budget = compute_encounter_budget(encounter, db)

    preset_name = None
    if encounter.preset_id:
        preset = (
            db.query(CombatDifficultyPreset)
            .filter(CombatDifficultyPreset.id == encounter.preset_id)
            .first()
        )
        preset_name = preset.name if preset else None

    monsters: list[VttMonster] = []
    images: dict[str, bytes] = {}
    for entry in encounter.encounter_monsters:
        r = resolved[entry.id]
        monster = entry.monster_stat_block
        image = None
        if monster.image_url:
            data = fetch_image_bytes(monster.image_url)
            if data is not None:
                filename = image_filename(monster.external_id, monster.image_url)
                image = VttImageRef(
                    filename=filename, sha256=hash_image_bytes(data), source_url=monster.image_url,
                )
                images[filename] = data

        monsters.append(VttMonster(
            entry_id=entry.id,
            external_id=monster.external_id,
            name=str(r.name.value),
            count=entry.count,
            hp_each=int(r.hp_each.value),
            ac=int(r.ac.value),
            attack_bonus=int(r.attack_bonus.value),
            damage_per_round=float(r.damage_per_round.value),
            speed=monster.speed,
            tags=monster.tags,
            notes=monster.notes,
            image=image,
        ))

    payload = VttExportPayload(
        combat=VttCombat(
            id=encounter.id,
            name=encounter.name,
            notes=encounter.notes if include_notes else None,
            difficulty_preset_name=preset_name,
            budget=VttBudgetSummary(
                expected_rounds=encounter.expected_rounds,
                hp_budget=budget.adjusted.hp_budget,
                damage_budget_per_round=budget.adjusted.damage_budget_per_round,
            ),
        ),
        monsters=monsters,
    )
    return payload, images


# ── Party helpers ─────────────────────────────────────────────────────────────

def _avg_attack_bonus(avg_level: float, party_size: int) -> float | None:
    """Same floor(level/2) + proficiency_bonus estimate party_profile.py uses."""
    if party_size <= 0:
        return None
    level = max(1, round(avg_level))
    return float(math.floor(level / 2) + proficiency_bonus_for_level(level))


def party_snapshot_from_campaign(campaign_id: str, db: DBSession) -> PartySnapshot:
    summary = get_campaign_party_summary(campaign_id, db)
    if summary.party_size == 0:
        raise ValueError(f"Campaign has no characters: {campaign_id!r}")
    return PartySnapshot(
        party_size=summary.party_size,
        total_hp=summary.total_hp,
        lowest_hp=summary.lowest_hp,
        avg_ac=summary.avg_ac,
        avg_attack_bonus=_avg_attack_bonus(summary.avg_level, summary.party_size),
        party_nova=summary.party_nova,
        party_sustained=summary.party_sustained,
    )


def refresh_party(encounter: SavedEncounter, db: DBSession) -> None:
    """Re-snapshot party_* columns from the campaign. Touches nothing else."""
    if not encounter.campaign_id:
        raise ValueError("Encounter has no campaign_id to refresh from")
    summary = get_campaign_party_summary(encounter.campaign_id, db)
    if summary.party_size == 0:
        # party_size has a DB CHECK (>= 1); a campaign with no characters yet
        # can't produce a valid snapshot.
        raise ValueError(f"Campaign has no characters: {encounter.campaign_id!r}")
    encounter.party_size = summary.party_size
    encounter.party_avg_level = round(summary.avg_level)
    encounter.party_avg_hp = summary.avg_hp
    encounter.party_total_hp = summary.total_hp
    encounter.party_lowest_hp = summary.lowest_hp
    encounter.party_avg_ac = summary.avg_ac
    encounter.party_nova_damage = summary.party_nova
    encounter.party_sustained_damage = summary.party_sustained
    encounter.party_avg_attack_bonus = _avg_attack_bonus(summary.avg_level, summary.party_size)


# ── Preset / budget-field writes ──────────────────────────────────────────────

def apply_preset(encounter: SavedEncounter, preset: CombatDifficultyPreset) -> None:
    """Copy the preset's budget values onto the encounter -- explicit, one-time,
    not a live link (the encounter keeps its own independent columns after)."""
    encounter.nova_rounds = preset.nova_rounds
    encounter.sustained_rounds = preset.sustained_rounds
    encounter.tpk_rounds = preset.tpk_rounds
    encounter.target_player_hit_pct = preset.target_player_hit_pct
    encounter.target_monster_hit_pct = preset.target_monster_hit_pct
    encounter.preset_id = preset.id


# ── Distribute remainder ──────────────────────────────────────────────────────

def distribute_remainder(
    encounter: SavedEncounter, mode: Literal["proportional", "equal"], db: DBSession
) -> None:
    """Thin DB wrapper around the Task 2.2 pure distribute_remainder --
    writes the resulting hp_each back onto each unlocked entry's override
    column. Locked entries' columns are left untouched (the calculator
    already leaves their hp_each value unchanged; this only avoids writing an
    explicit override where none existed before). Entries have no damage
    lock (only hp_locked exists on the model), so this only ever touches HP.
    """
    resolved = resolve_encounter_entries(encounter, db)
    settings = _budget_settings_from_encounter(encounter, db)
    party = _party_snapshot_from_encounter(encounter)
    budget = compute_budget(party, settings, _model_adjustments_from_encounter(encounter))
    hp_budget = budget.raw.hp_budget

    allocation_entries = _allocation_entries(encounter, resolved)
    updated_entries, _residual = _distribute_remainder_pure(allocation_entries, hp_budget, mode)

    entries_by_id = {e.id: e for e in encounter.encounter_monsters}
    for updated in updated_entries:
        entry = entries_by_id[updated.entry_id]
        if not entry.hp_locked:
            entry.hp_each = updated.hp_each


# ── Duplicate ──────────────────────────────────────────────────────────────────

def duplicate_encounter(encounter: SavedEncounter, db: DBSession) -> SavedEncounter:
    new_id = str(uuid.uuid4())
    copy = SavedEncounter(
        id=new_id, name=f"{encounter.name} (copy)",
        encounter_template_id=encounter.encounter_template_id,
        gm_profile_id=encounter.gm_profile_id, preset_id=encounter.preset_id,
        campaign_id=encounter.campaign_id,
        difficulty=encounter.difficulty, party_size=encounter.party_size,
        party_avg_level=encounter.party_avg_level, party_avg_hp=encounter.party_avg_hp,
        party_total_hp=encounter.party_total_hp, party_lowest_hp=encounter.party_lowest_hp,
        party_avg_ac=encounter.party_avg_ac, party_nova_damage=encounter.party_nova_damage,
        party_sustained_damage=encounter.party_sustained_damage,
        party_avg_attack_bonus=encounter.party_avg_attack_bonus,
        expected_rounds=encounter.expected_rounds, expected_rounds_min=encounter.expected_rounds_min,
        expected_rounds_max=encounter.expected_rounds_max,
        nova_rounds=encounter.nova_rounds, sustained_rounds=encounter.sustained_rounds,
        tpk_rounds=encounter.tpk_rounds, target_player_hit_pct=encounter.target_player_hit_pct,
        target_monster_hit_pct=encounter.target_monster_hit_pct, baseline_ac=encounter.baseline_ac,
        balance_mode=encounter.balance_mode, model_adjustments=encounter.model_adjustments,
        notes=encounter.notes, status="draft",
    )
    db.add(copy)
    db.flush()

    for entry in encounter.encounter_monsters:
        monster = entry.monster_stat_block
        if monster.is_saved_template:
            new_monster_id = monster.id
        else:
            # Combat-local monster: must be deep-copied too, not shared --
            # monster_stat_block_id has ondelete=RESTRICT, so two encounters
            # sharing one combat-local row would make either deletion fail.
            new_monster = copy_monster_stat_block(monster, db)
            new_monster_id = new_monster.id
        db.add(SavedEncounterMonster(
            id=str(uuid.uuid4()), saved_encounter_id=new_id, monster_stat_block_id=new_monster_id,
            count=entry.count, sort_order=entry.sort_order, hp_each=entry.hp_each,
            ac_override=entry.ac_override, attack_bonus_override=entry.attack_bonus_override,
            name_override=entry.name_override, damage_override=entry.damage_override,
            hp_locked=entry.hp_locked, notes=entry.notes,
        ))
    return copy


# ── Save as template ───────────────────────────────────────────────────────────

def save_as_template(
    encounter: SavedEncounter, name: str, description: str | None, db: DBSession
) -> EncounterTemplate:
    """Capture this combat's *actual* per-entry hp/damage shares, normalized
    across just these entries (not against the abstract hp/damage budget,
    which may be over- or under-allocated) -- quickstart always renormalizes
    slot shares to sum to 100 across the slots it's given, so storing them
    pre-normalized here is what makes the round trip reproduce the same
    shares instead of rescaling them.
    """
    resolved = resolve_encounter_entries(encounter, db)
    entries = sorted(encounter.encounter_monsters, key=lambda m: m.sort_order)

    group_hp = {e.id: e.count * int(resolved[e.id].hp_each.value) for e in entries}
    group_damage = {e.id: e.count * float(resolved[e.id].damage_per_round.value) for e in entries}
    total_hp = sum(group_hp.values()) or 1.0
    total_damage = sum(group_damage.values()) or 1.0

    template = EncounterTemplate(id=str(uuid.uuid4()), name=name, description=description, is_custom=True)
    db.add(template)
    db.flush()

    for idx, entry in enumerate(entries):
        monster = entry.monster_stat_block
        hp_share_pct = round(group_hp[entry.id] / total_hp * 100)
        damage_share_pct = round(group_damage[entry.id] / total_damage * 100)

        attacks_per_round = None
        primary_turn = resolve_monster_primary_turn(monster.id, db)
        if primary_turn.turn_id is not None:
            turn = (
                db.query(CharacterCombatTurn)
                .options(selectinload(CharacterCombatTurn.line_items))
                .filter(CharacterCombatTurn.id == primary_turn.turn_id)
                .first()
            )
            if turn is not None:
                attacks_per_round = sum(li.quantity for li in turn.line_items) or 1

        db.add(EncounterTemplateSlot(
            id=str(uuid.uuid4()), encounter_template_id=template.id,
            combat_role_archetype_id=monster.combat_role_archetype_id,
            default_count=entry.count, is_required=False, sort_order=idx,
            label=resolved[entry.id].name.value,
            hp_share_pct=hp_share_pct, damage_share_pct=damage_share_pct,
            attacks_per_round=attacks_per_round,
        ))
    return template


# ── Quickstart ─────────────────────────────────────────────────────────────────

class QuickstartRequest:
    """Plain holder so this module doesn't need to import the router's schema."""

    def __init__(
        self,
        template_id: str,
        campaign_id: str,
        gm_profile_id: str,
        preset_id: str | None,
        preset: PresetInput | None,
        slot_overrides: dict[str, SlotOverride],
        party_override: PartySnapshot | None = None,
    ) -> None:
        self.template_id = template_id
        self.campaign_id = campaign_id
        self.gm_profile_id = gm_profile_id
        self.preset_id = preset_id
        self.preset = preset
        self.slot_overrides = slot_overrides
        self.party_override = party_override


def _gm_settings_from_profile(profile: GMProfile) -> GmSettingsInput:
    return GmSettingsInput(
        lethality=LethalitySettingsIn.model_validate(profile.lethality, from_attributes=True),
        action_economy=ActionEconomySettingsIn.model_validate(profile.action_economy, from_attributes=True),
        minion=MinionSettingsIn.model_validate(profile.minion, from_attributes=True),
        warnings=WarningSettingsIn.model_validate(profile.warnings, from_attributes=True),
    )


def build_quickstart_draft_for_request(body: QuickstartRequest, db: DBSession) -> DraftPlannedCombat:
    template = (
        db.query(EncounterTemplate)
        .options(selectinload(EncounterTemplate.slots).selectinload(EncounterTemplateSlot.combat_role))
        .filter(EncounterTemplate.id == body.template_id)
        .first()
    )
    if template is None:
        raise ValueError(f"Encounter template not found: {body.template_id!r}")

    if body.preset_id is not None:
        preset_row = db.query(CombatDifficultyPreset).filter(
            CombatDifficultyPreset.id == body.preset_id
        ).first()
        if preset_row is None:
            raise ValueError(f"Preset not found: {body.preset_id!r}")
        preset = PresetInput(
            nova_rounds=float(preset_row.nova_rounds),
            sustained_rounds=float(preset_row.sustained_rounds),
            tpk_rounds=float(preset_row.tpk_rounds),
            target_player_hit_pct=preset_row.target_player_hit_pct,
            target_monster_hit_pct=preset_row.target_monster_hit_pct,
        )
    else:
        assert body.preset is not None  # enforced by QuickstartIn's model_validator
        preset = body.preset

    profile = _load_profile(body.gm_profile_id, db)
    gm_settings = _gm_settings_from_profile(profile)
    available_flavors = _load_flavors(db)
    party = body.party_override if body.party_override is not None else party_snapshot_from_campaign(
        body.campaign_id, db
    )

    rs_orm = get_campaign_rule_system(body.campaign_id, db)
    rule_system = get_rule_system(rs_orm.slug)

    template_input = TemplateInput(
        name=template.name,
        slots=[
            TemplateSlotInput(
                slot_id=slot.id,
                label=slot.label,
                combat_role_id=slot.combat_role_archetype_id,
                combat_role_name=slot.combat_role.name,
                hp_share_tier=slot.combat_role.hp_share_tier,
                damage_profile=slot.combat_role.damage_profile,
                is_minion=slot.combat_role.is_minion,
                default_attack_count=slot.combat_role.default_attack_count,
                count=slot.default_count,
                hp_share_pct=slot.hp_share_pct,
                damage_share_pct=slot.damage_share_pct,
                attacks_per_round=slot.attacks_per_round,
                creature_archetype_id=None,
            )
            for slot in template.slots
        ],
    )

    return build_quickstart_draft(
        template=template_input,
        preset=preset,
        party=party,
        slot_overrides=body.slot_overrides,
        gm_settings=gm_settings,
        available_flavors=available_flavors,
        rule_system=rule_system,
    )
