// Planned combat, preset, quickstart, and name-suggestion types (Combat
// Planner rework Tasks 1.3/1.5/2.3/3.3).

import type { ModelAdjustments, PartySnapshot, TallyResult } from '../lib/combatBudget'
import type { MonsterLibraryCreate, MonsterStatBlock } from './monsterLibrary'

// ── Difficulty presets (GM-profile scoped, distinct from the static Preset
// list in monsterFactory.ts) ──────────────────────────────────────────────────

export interface CombatDifficultyPresetInput {
  name: string
  sort_order?: number
  nova_rounds: number
  sustained_rounds: number
  tpk_rounds: number
  target_player_hit_pct: number
  target_monster_hit_pct: number
}

export interface CombatDifficultyPreset extends CombatDifficultyPresetInput {
  id: string
  gm_profile_id: string
  created_at: string
  updated_at: string
}

// ── Resolved entries (Task 1.3's library -> tag -> override layers) ──────────

export type ResolvedProvenance = 'library' | 'tag' | 'override'

export interface ResolvedField {
  value: number | string
  provenance: ResolvedProvenance
}

export interface ResolvedMonster {
  name: ResolvedField
  hp_each: ResolvedField
  ac: ResolvedField
  attack_bonus: ResolvedField
  damage_per_round: ResolvedField
}

// ── Kill-Order Curve (Task 6.1, optional) ─────────────────────────────────────

export interface KillOrderRoundResult {
  round: number
  monsters_remaining: number
  hp_remaining: number
  monster_damage_this_round: number
  cumulative_party_damage: number
}

export interface KillOrderResult {
  highest_damage_per_hp: KillOrderRoundResult[]
  lowest_hp: KillOrderRoundResult[]
  highest_hp: KillOrderRoundResult[]
}

// ── Saved encounters (planned combats) ────────────────────────────────────────

export interface SavedEncounterMonster {
  id: string
  count: number
  sort_order: number
  monster_stat_block: MonsterStatBlock
  hp_each: number | null
  ac_override: number | null
  attack_bonus_override: number | null
  name_override: string | null
  damage_override: number | null
  hp_locked: boolean
  notes: string | null
}

export interface SavedEncounterSummary {
  id: string
  name: string
  difficulty: string
  party_size: number
  party_avg_level: number
  expected_rounds: number
  total_monster_count: number
  created_at: string
}

export interface SavedEncounter {
  id: string
  name: string
  gm_profile_id: string | null
  difficulty: string
  party_size: number
  party_avg_level: number
  party_avg_hp: number
  party_total_hp: number
  party_lowest_hp: number
  party_avg_ac: number
  party_nova_damage: number
  party_sustained_damage: number
  party_avg_attack_bonus: number | null
  expected_rounds: number
  expected_rounds_min: number
  expected_rounds_max: number
  preset_id: string | null
  campaign_id: string | null
  /** Decimal on the backend -- pydantic serializes it as a numeric string, not a JSON number. */
  nova_rounds: string
  sustained_rounds: string
  tpk_rounds: string
  target_player_hit_pct: number
  target_monster_hit_pct: number
  baseline_ac: number | null
  balance_mode: string
  model_adjustments: ModelAdjustments | null
  notes: string | null
  status: string
  created_at: string
  updated_at: string
  encounter_monsters: SavedEncounterMonster[]
  total_monster_count: number
  /** Always computed server side, never stored (Task 3.3). Keyed by entry id. */
  resolved_entries: Record<string, ResolvedMonster>
  tally: TallyResult | null
}

export interface PagedEncounters {
  items: SavedEncounterSummary[]
  total: number
  page: number
  per_page: number
}

export interface EncounterListFilters {
  name?: string
  status?: string
  campaign_id?: string
  preset_id?: string
  page?: number
  per_page?: number
}

/** Create a blank combat, or persist a quickstart draft (campaign_id + a
 * matching preset_id are required when draft is given). */
export interface PlannedCombatCreateInput {
  draft?: DraftPlannedCombat | null
  name: string
  gm_profile_id?: string | null
  campaign_id?: string | null
  preset_id?: string | null
}

export interface EncounterUpdateInput {
  name?: string
  notes?: string | null
  status?: string
  nova_rounds?: number
  sustained_rounds?: number
  tpk_rounds?: number
  target_player_hit_pct?: number
  target_monster_hit_pct?: number
  baseline_ac?: number | null
  model_adjustments?: Record<string, unknown> | null
  /** Manual party snapshot override -- only meaningful when campaign_id is null. */
  party_size?: number
  party_avg_level?: number
  party_avg_hp?: number
  party_total_hp?: number
  party_lowest_hp?: number
  party_avg_ac?: number
  party_nova_damage?: number
  party_sustained_damage?: number
  party_avg_attack_bonus?: number | null
}

export interface ApplyPresetInput {
  preset_id: string
}

export interface DistributeRemainderInput {
  mode: 'proportional' | 'equal'
}

export interface SaveAsTemplateInput {
  name: string
  description?: string | null
}

// ── Entries ───────────────────────────────────────────────────────────────────

/** Either an existing library monster (monster_stat_block_id) or an inline
 * combat-local monster (inline_monster) -- never both, never neither. */
export interface EncounterEntryInput {
  monster_stat_block_id?: string | null
  inline_monster?: MonsterLibraryCreate | null
  count?: number
  hp_each?: number | null
  ac_override?: number | null
  attack_bonus_override?: number | null
  name_override?: string | null
  damage_override?: number | null
  hp_locked?: boolean
  notes?: string | null
}

export type EncounterEntryUpdateInput = Partial<
  Omit<EncounterEntryInput, 'monster_stat_block_id' | 'inline_monster'>
>

export interface EncounterEntryReorderItem {
  id: string
  sort_order: number
}

export interface EntryWriteResult {
  entry: SavedEncounterMonster | null
  tally: TallyResult
}

// ── Quickstart ─────────────────────────────────────────────────────────────────

export interface PresetInput {
  nova_rounds: number
  sustained_rounds: number
  tpk_rounds: number
  target_player_hit_pct: number
  target_monster_hit_pct: number
}

export interface SlotOverride {
  count?: number | null
  hp_share_pct?: number | null
  damage_share_pct?: number | null
  attacks_per_round?: number | null
  creature_archetype_id?: string | null
}

/** Exactly one of preset_id or preset must be given. */
export interface QuickstartInput {
  template_id: string
  campaign_id: string
  gm_profile_id: string
  preset_id?: string | null
  preset?: PresetInput | null
  slot_overrides?: Record<string, SlotOverride>
  /** Lets the wizard's Party step edit what the campaign would otherwise supply. */
  party_override?: PartySnapshot | null
}

export interface DraftDamageSource {
  name: string
  damage_dice_count: number
  damage_die_size: number
  flat_modifier: number
  dice_notation: string
  quantity: number
  per_attack_average: number
}

export interface DraftMonsterSlot {
  slot_id: string
  label: string
  combat_role_name: string
  count: number
  hp_each: number
  hp_share_pct: number
  damage_per_round_each: number
  damage_share_pct: number
  damage_source: DraftDamageSource
  suggested_ac: number | null
  suggested_attack_bonus: number
}

/** Unpersisted draft returned by POST /quickstart -- nothing is saved until
 * it's passed back via PlannedCombatCreateInput.draft. */
export interface DraftPlannedCombat {
  template_name: string
  hp_budget: number
  damage_budget_per_round: number
  achieved_total_hp: number
  achieved_total_damage_per_round: number
  hp_share_total_pct: number
  damage_share_total_pct: number
  slots: DraftMonsterSlot[]
  warnings: string[]
}

// ── Name suggestions ─────────────────────────────────────────────────────────

export type NameSuggestionKind = 'monster' | 'damage_source'

export interface NameSuggestion {
  id: string
  kind: NameSuggestionKind
  name: string
  tags: string[] | null
  gm_profile_id: string | null
  is_custom: boolean
  created_at: string
}

export interface NameSuggestionCreate {
  kind: NameSuggestionKind
  name: string
  gm_profile_id: string
  tags?: string[]
}
