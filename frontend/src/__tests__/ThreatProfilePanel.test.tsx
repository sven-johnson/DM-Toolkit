import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { ThreatProfilePanel } from '../components/PlannedCombat/ThreatProfilePanel'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { MonsterStatBlock } from '../types/monsterLibrary'
import type { ResolvedMonster, SavedEncounter, SavedEncounterMonster } from '../types/plannedCombat'

function makeMonster(overrides: Partial<MonsterStatBlock> = {}): MonsterStatBlock {
  return {
    id: 'm-1', name: 'Goblin', creature_archetype_id: null, combat_role_archetype_id: 'role-1',
    gm_profile_id: null, is_boss: false, level_tier: 1, hp: 10, ac: 13, attack_bonus: 4, save_dc: 10,
    speed: 30, str_score: 10, dex_score: 14, con_score: 10, int_score: 8, wis_score: 8, cha_score: 8,
    damage_immunities: null, damage_resistances: null, condition_immunities: null,
    has_legendary_actions: false, legendary_action_count: 0, has_lair_actions: false,
    actions: null, legendary_actions: null, lair_actions: null, is_saved_template: true,
    external_id: 'ext-1', image_url: null, tags: [], notes: null, origin: 'manual',
    created_at: '2024-01-01', updated_at: '2024-01-01', damage_per_round: 5,
    ...overrides,
  }
}

function makeEntry(overrides: Partial<SavedEncounterMonster> = {}): SavedEncounterMonster {
  return {
    id: 'entry-1', count: 2, sort_order: 0, monster_stat_block: makeMonster(),
    hp_each: null, ac_override: null, attack_bonus_override: null, name_override: null,
    damage_override: null, hp_locked: false, notes: null,
    ...overrides,
  }
}

function makeResolved(overrides: Partial<ResolvedMonster> = {}): ResolvedMonster {
  return {
    name: { value: 'Goblin', provenance: 'library' },
    hp_each: { value: 10, provenance: 'library' },
    ac: { value: 13, provenance: 'library' },
    attack_bonus: { value: 4, provenance: 'library' },
    damage_per_round: { value: 5, provenance: 'library' },
    ...overrides,
  }
}

function makeEncounter(overrides: Partial<SavedEncounter> = {}): SavedEncounter {
  return {
    id: 'enc-1', name: 'Test Combat', gm_profile_id: 'gm-1', difficulty: 'medium',
    party_size: 4, party_avg_level: 5, party_avg_hp: 35, party_total_hp: 140,
    party_lowest_hp: 28, party_avg_ac: 15, party_nova_damage: 60, party_sustained_damage: 24,
    party_avg_attack_bonus: 6, expected_rounds: 4, expected_rounds_min: 3, expected_rounds_max: 5,
    preset_id: null, campaign_id: 'camp-1', nova_rounds: '1.0', sustained_rounds: '2.0',
    tpk_rounds: '6.0', target_player_hit_pct: 55, target_monster_hit_pct: 60, baseline_ac: null,
    balance_mode: 'white_box', model_adjustments: null, notes: null, status: 'draft',
    created_at: '2024-01-01', updated_at: '2024-01-01',
    encounter_monsters: [makeEntry({ id: 'entry-1' }), makeEntry({
      id: 'entry-2', count: 1,
      monster_stat_block: makeMonster({ id: 'm-2', name: 'Ogre Boss', hp: 50, damage_per_round: 20 }),
    })],
    total_monster_count: 3,
    resolved_entries: {
      'entry-1': makeResolved(),
      'entry-2': makeResolved({
        name: { value: 'Ogre Boss', provenance: 'library' },
        hp_each: { value: 50, provenance: 'library' },
        damage_per_round: { value: 20, provenance: 'library' },
      }),
    },
    tally: null,
    ...overrides,
  }
}

const KILL_ORDER_RESPONSE = {
  highest_damage_per_hp: [
    { round: 1, monsters_remaining: 2, hp_remaining: 30, monster_damage_this_round: 20, cumulative_party_damage: 20 },
    { round: 2, monsters_remaining: 0, hp_remaining: 0, monster_damage_this_round: 0, cumulative_party_damage: 20 },
  ],
  lowest_hp: [
    { round: 1, monsters_remaining: 2, hp_remaining: 40, monster_damage_this_round: 30, cumulative_party_damage: 30 },
    { round: 2, monsters_remaining: 0, hp_remaining: 0, monster_damage_this_round: 0, cumulative_party_damage: 30 },
  ],
  highest_hp: [
    { round: 1, monsters_remaining: 2, hp_remaining: 40, monster_damage_this_round: 30, cumulative_party_damage: 30 },
    { round: 2, monsters_remaining: 1, hp_remaining: 10, monster_damage_this_round: 10, cumulative_party_damage: 40 },
    { round: 3, monsters_remaining: 0, hp_remaining: 0, monster_damage_this_round: 0, cumulative_party_damage: 40 },
  ],
}

function renderPanel(encounter: SavedEncounter) {
  server.use(
    http.get(`${BASE}/monster-factory/encounters/:id/kill-order`, () => HttpResponse.json(KILL_ORDER_RESPONSE)),
  )
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <ThreatProfilePanel encounter={encounter} />
    </QueryClientProvider>,
  )
}

test('renders nothing when there are no entries', () => {
  renderPanel(makeEncounter({ encounter_monsters: [], resolved_entries: {}, total_monster_count: 0 }))
  expect(screen.queryByText('Threat Profile')).not.toBeInTheDocument()
})

test('shows the entries sorted by damage per HP, highest first, labeled "Kill these first"', async () => {
  renderPanel(makeEncounter())
  await waitFor(() => expect(screen.getByText('Kill these first')).toBeInTheDocument())
  const rows = screen.getAllByRole('row').slice(1) // skip header row
  // Ogre Boss: 20/50 = 0.4 per HP; Goblin: 5/10 = 0.5 per HP -- Goblin first.
  expect(rows[0]).toHaveTextContent('Goblin')
  expect(rows[1]).toHaveTextContent('Ogre Boss')
})

test('shows the plain-language caption and the approximation caveat', async () => {
  renderPanel(makeEncounter())
  expect(screen.getByText(/Priority changes how much damage the party takes/)).toBeInTheDocument()
  await waitFor(() => expect(screen.getByText(/Approximation:/)).toBeInTheDocument())
  expect(screen.getByText(/no healing/)).toBeInTheDocument()
})

test('shows a strategy-comparison chart with a legend for all three strategies and their totals', async () => {
  renderPanel(makeEncounter())
  await waitFor(() => expect(screen.getByRole('img', { name: /Monster damage output per round/ })).toBeInTheDocument())
  expect(screen.getByText(/Kill these first — total 20\.0 damage taken/)).toBeInTheDocument()
  expect(screen.getByText(/Lowest HP first — total 30\.0 damage taken/)).toBeInTheDocument()
  expect(screen.getByText(/Highest HP first — total 40\.0 damage taken/)).toBeInTheDocument()
})
