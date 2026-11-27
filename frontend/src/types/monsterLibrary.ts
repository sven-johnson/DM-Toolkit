// Monster library and damage source types (Combat Planner rework Tasks
// 1.1/1.4/2.1/3.1/3.2). Damage sources are shared by character and monster
// owners -- the same shape either way, just a different owning route.

import type { CharacterTurnSummary } from './index'

export interface MonsterActionText {
  name: string
  description: string
}

export interface MonsterStatBlock {
  id: string
  name: string
  creature_archetype_id: string | null
  combat_role_archetype_id: string
  gm_profile_id: string | null
  is_boss: boolean
  level_tier: number
  hp: number
  ac: number
  attack_bonus: number
  save_dc: number
  speed: number
  str_score: number
  dex_score: number
  con_score: number
  int_score: number
  wis_score: number
  cha_score: number
  damage_immunities: string[] | null
  damage_resistances: string[] | null
  condition_immunities: string[] | null
  has_legendary_actions: boolean
  legendary_action_count: number
  has_lair_actions: boolean
  /** @deprecated superseded by damage_sources + combat_turns (Task 1.4). Historical display only. */
  actions: Record<string, unknown>[] | null
  legendary_actions: MonsterActionText[] | null
  lair_actions: MonsterActionText[] | null
  is_saved_template: boolean
  external_id: string
  image_url: string | null
  tags: string[]
  notes: string | null
  origin: 'manual' | 'quickstart' | 'legacy' | 'fork'
  created_at: string
  updated_at: string
  /** Primary standard turn's total, resolved from damage sources. Null until a primary turn exists. */
  damage_per_round: number | null
}

export interface MonsterLibraryCreate {
  name: string
  creature_archetype_id?: string | null
  combat_role_archetype_id?: string | null
  is_boss?: boolean
  level_tier?: number
  hp: number
  ac: number
  attack_bonus: number
  save_dc?: number
  speed?: number
  str_score?: number
  dex_score?: number
  con_score?: number
  int_score?: number
  wis_score?: number
  cha_score?: number
  tags?: string[]
  notes?: string | null
  legendary_actions?: MonsterActionText[]
  lair_actions?: MonsterActionText[]
}

export type MonsterLibraryUpdate = Partial<MonsterLibraryCreate>

export interface MonsterLibraryDetail extends MonsterStatBlock {
  damage_sources: DamageSource[]
  primary_turn: CharacterTurnSummary | null
  derived_actions_text: string
}

/** A monster's stat block as seen from one combat entry (a planned combat's
 * entry or the scene enemy linked to it) -- name/hp/ac/attack_bonus/
 * damage_per_round are the per-combat *effective* values, not the library's
 * raw stat block (Combat Planner rework Task 5.2). */
export interface CombatStatBlock extends MonsterLibraryDetail {
  overrides_applied: boolean
  encounter_id: string
  entry_id: string
}

export interface PagedMonsterLibrary {
  items: MonsterStatBlock[]
  total: number
  page: number
  per_page: number
}

export interface MonsterLibraryListFilters {
  q?: string
  tag?: string
  include_local?: boolean
  page?: number
  per_page?: number
}

// ── Damage sources ────────────────────────────────────────────────────────────

export interface DamageSource {
  id: number
  character_id: string | null
  monster_stat_block_id: string | null
  name: string
  kind: string | null
  usage_type: string
  damage_dice_count: number
  damage_die_size: number
  flat_modifier: number
  average_override: number | null
  damage_type: string | null
  range_text: string | null
  attack_bonus: number | null
  save_dc: number | null
  save_ability: string | null
  notes: string | null
  sort_order: number
  average_damage: number
  dice_notation: string
  created_at: string
  updated_at: string
}

export interface DamageSourceCreate {
  name: string
  kind?: string | null
  usage_type?: string
  damage_dice_count?: number
  damage_die_size?: number
  flat_modifier?: number
  average_override?: number | null
  damage_type?: string | null
  range_text?: string | null
  attack_bonus?: number | null
  save_dc?: number | null
  save_ability?: string | null
  notes?: string | null
  sort_order?: number
}

export type DamageSourceUpdate = Partial<DamageSourceCreate>

export interface DamageSourceUsageTurn {
  turn_id: number
  turn_name: string
  turn_type: string
  quantity: number
}

export interface DamageSourceUsageEncounter {
  encounter_id: string
  name: string
}

export interface DamageSourceUsage {
  turns: DamageSourceUsageTurn[]
  saved_encounters: DamageSourceUsageEncounter[]
}
