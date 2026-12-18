import { render, screen } from '@testing-library/react'
import { AllocationBar } from '../components/PlannedCombat/AllocationBar'
import type { MonsterStatBlock } from '../types/monsterLibrary'
import type { ResolvedMonster, SavedEncounter, SavedEncounterMonster } from '../types/plannedCombat'
import type { TallyResult } from '../lib/combatBudget'

function makeMonster(overrides: Partial<MonsterStatBlock> = {}): MonsterStatBlock {
  return {
    id: 'm-1', name: 'Goblin', creature_archetype_id: null, combat_role_archetype_id: 'role-1',
    gm_profile_id: null, is_boss: false, level_tier: 1, hp: 10, ac: 13, attack_bonus: 4, save_dc: 10,
    speed: 30, str_score: 8, dex_score: 14, con_score: 10, int_score: 10, wis_score: 8, cha_score: 8,
    damage_immunities: null, damage_resistances: null, condition_immunities: null,
    has_legendary_actions: false, legendary_action_count: 0, has_lair_actions: false,
    actions: null, legendary_actions: null, lair_actions: null, is_saved_template: true,
    external_id: 'ext-1', image_url: null, tags: [], notes: null, origin: 'manual',
    created_at: '2024-01-01', updated_at: '2024-01-01', damage_per_round: 5,
    ...overrides,
  }
}

function makeEntry(id: string, overrides: Partial<SavedEncounterMonster> = {}): SavedEncounterMonster {
  return {
    id, count: 1, sort_order: 0, monster_stat_block: makeMonster({ id: `${id}-monster`, name: id }),
    hp_each: null, ac_override: null, attack_bonus_override: null, name_override: null,
    damage_override: null, hp_locked: false, notes: null,
    ...overrides,
  }
}

function makeEncounter(
  entries: SavedEncounterMonster[], resolvedEntries: Record<string, ResolvedMonster>,
): SavedEncounter {
  return {
    id: 'enc-1', name: 'Test', gm_profile_id: null, difficulty: 'medium',
    party_size: 4, party_avg_level: 5, party_avg_hp: 35, party_total_hp: 140,
    party_lowest_hp: 28, party_avg_ac: 15, party_nova_damage: 60, party_sustained_damage: 24,
    party_avg_attack_bonus: 6, expected_rounds: 4, expected_rounds_min: 3, expected_rounds_max: 5,
    preset_id: null, campaign_id: 'camp-1', nova_rounds: '1.0', sustained_rounds: '2.0',
    tpk_rounds: '6.0', target_player_hit_pct: 55, target_monster_hit_pct: 60, baseline_ac: null,
    balance_mode: 'white_box', model_adjustments: null, notes: null, status: 'draft',
    created_at: '2024-01-01', updated_at: '2024-01-01', encounter_monsters: entries, total_monster_count: entries.length,
    resolved_entries: resolvedEntries, tally: null,
  }
}

function makeTally(perEntry: TallyResult['adjusted']['per_entry'], allocatedHp: number): TallyResult {
  const side = {
    allocated_hp: allocatedHp, hp_pct_of_budget: null, hp_band: null,
    monster_damage_per_round: 0, damage_pct_of_budget: null, damage_band: null,
    rounds_to_tpk_current: null, rounds_to_clear_current: null, weakest_pc_clock: null,
    per_entry: perEntry,
  }
  return { raw: side, adjusted: side }
}

test('shows an Unallocated segment when under budget', () => {
  const entries = [makeEntry('goblin-1')]
  const resolved = { 'goblin-1': {
    name: { value: 'Goblin', provenance: 'library' as const },
    hp_each: { value: 10, provenance: 'library' as const },
    ac: { value: 13, provenance: 'library' as const },
    attack_bonus: { value: 4, provenance: 'library' as const },
    damage_per_round: { value: 5, provenance: 'library' as const },
  } }
  const tally = makeTally({ 'goblin-1': { group_hp: 10, hp_share_pct: 10, group_damage: 5, damage_per_hp: 0.5 } }, 10)
  render(<AllocationBar encounter={makeEncounter(entries, resolved)} tally={tally} hpBudget={100} />)

  expect(screen.getByText(/Goblin \(10\)/)).toBeInTheDocument()
  expect(screen.getByText(/Unallocated \(90\)/)).toBeInTheDocument()
})

test('shows an Over budget segment when allocated exceeds the budget', () => {
  const entries = [makeEntry('goblin-1')]
  const resolved = { 'goblin-1': {
    name: { value: 'Goblin', provenance: 'library' as const },
    hp_each: { value: 60, provenance: 'library' as const },
    ac: { value: 13, provenance: 'library' as const },
    attack_bonus: { value: 4, provenance: 'library' as const },
    damage_per_round: { value: 5, provenance: 'library' as const },
  } }
  const tally = makeTally({ 'goblin-1': { group_hp: 60, hp_share_pct: 120, group_damage: 5, damage_per_hp: 0.5 } }, 60)
  render(<AllocationBar encounter={makeEncounter(entries, resolved)} tally={tally} hpBudget={50} />)

  expect(screen.getByText(/Over budget \(10\)/)).toBeInTheDocument()
})

test('shows a hint instead of the bar when there is no HP budget yet', () => {
  render(<AllocationBar encounter={makeEncounter([], {})} tally={makeTally({}, 0)} hpBudget={0} />)
  expect(screen.getByText(/Set an HP budget/)).toBeInTheDocument()
})
