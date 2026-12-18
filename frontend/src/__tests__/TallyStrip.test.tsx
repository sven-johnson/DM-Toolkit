import { render, screen } from '@testing-library/react'
import { TallyStrip } from '../components/PlannedCombat/TallyStrip'
import type { SavedEncounter, SavedEncounterMonster, ResolvedMonster } from '../types/plannedCombat'
import type { MonsterStatBlock } from '../types/monsterLibrary'

function makeEncounter(overrides: Partial<SavedEncounter> = {}): SavedEncounter {
  return {
    id: 'enc-1', name: 'Test Combat', gm_profile_id: null, difficulty: 'medium',
    party_size: 4, party_avg_level: 5, party_avg_hp: 35, party_total_hp: 140,
    party_lowest_hp: 28, party_avg_ac: 15, party_nova_damage: 60, party_sustained_damage: 24,
    party_avg_attack_bonus: 6, expected_rounds: 4, expected_rounds_min: 3, expected_rounds_max: 5,
    preset_id: null, campaign_id: 'camp-1', nova_rounds: '1.0', sustained_rounds: '2.0',
    tpk_rounds: '6.0', target_player_hit_pct: 55, target_monster_hit_pct: 60, baseline_ac: null,
    balance_mode: 'white_box', model_adjustments: null, notes: null, status: 'draft',
    created_at: '2024-01-01', updated_at: '2024-01-01', encounter_monsters: [], total_monster_count: 0,
    resolved_entries: {}, tally: null,
    ...overrides,
  }
}

function makeEntry(id: string, count: number, hpEach: number, dprEach: number): {
  monster: SavedEncounterMonster
  resolved: ResolvedMonster
} {
  const stub = {} as MonsterStatBlock
  return {
    monster: {
      id, count, sort_order: 0, monster_stat_block: stub, hp_each: hpEach,
      ac_override: null, attack_bonus_override: null, name_override: null,
      damage_override: null, hp_locked: false, notes: null,
    },
    resolved: {
      name: { value: 'Goblin', provenance: 'library' },
      hp_each: { value: hpEach, provenance: 'library' },
      ac: { value: 13, provenance: 'library' },
      attack_bonus: { value: 4, provenance: 'library' },
      damage_per_round: { value: dprEach, provenance: 'library' },
    },
  }
}

test('computes meters client side when there is no server tally yet', () => {
  const { monster, resolved } = makeEntry('m-1', 2, 10, 5)
  const encounter = makeEncounter({
    encounter_monsters: [monster],
    resolved_entries: { 'm-1': resolved },
  })
  render(<TallyStrip encounter={encounter} />)

  // HP budget = 1*60 + 2*24 = 108; allocated = 2*10 = 20
  expect(screen.getByText('20 / 108')).toBeInTheDocument()
  // Damage budget/round = 140/6 = 23.3; monster damage = 2*5 = 10.0
  expect(screen.getByText('10.0 / 23.3')).toBeInTheDocument()
  expect(screen.getByText(/Weakest PC drops in about/)).toBeInTheDocument()
})

test('uses the server tally when present and shows band labels', () => {
  const encounter = makeEncounter({
    tally: {
      raw: {
        allocated_hp: 100, hp_pct_of_budget: 92.6, hp_band: 'under',
        monster_damage_per_round: 20, damage_pct_of_budget: 85.7, damage_band: 'under',
        rounds_to_tpk_current: 7, rounds_to_clear_current: 5, weakest_pc_clock: 1.4, per_entry: {},
      },
      adjusted: {
        allocated_hp: 100, hp_pct_of_budget: 92.6, hp_band: 'under',
        monster_damage_per_round: 20, damage_pct_of_budget: 85.7, damage_band: 'under',
        rounds_to_tpk_current: 7, rounds_to_clear_current: 5, weakest_pc_clock: 1.4, per_entry: {},
      },
    },
  })
  render(<TallyStrip encounter={encounter} />)
  expect(screen.getByText('100 / 108')).toBeInTheDocument()
  expect(screen.getAllByText(/Under budget/).length).toBeGreaterThan(0)
  expect(screen.getByText('Weakest PC drops in about 1.4 rounds under focus fire.')).toBeInTheDocument()
})

test('shows an unavailable message when no monster damage has been allocated', () => {
  render(<TallyStrip encounter={makeEncounter()} />)
  expect(screen.getByText(/Weakest PC clock unavailable/)).toBeInTheDocument()
})
