import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { PlannedCombatSummaryPage } from '../pages/PlannedCombatSummaryPage'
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
    id: 'enc-1', name: 'Goblin Ambush', gm_profile_id: 'gm-1', difficulty: 'medium',
    party_size: 4, party_avg_level: 5, party_avg_hp: 35, party_total_hp: 140,
    party_lowest_hp: 28, party_avg_ac: 15, party_nova_damage: 60, party_sustained_damage: 24,
    party_avg_attack_bonus: 6, expected_rounds: 4, expected_rounds_min: 3, expected_rounds_max: 5,
    preset_id: null, campaign_id: null, nova_rounds: '1.0', sustained_rounds: '2.0',
    tpk_rounds: '6.0', target_player_hit_pct: 55, target_monster_hit_pct: 60, baseline_ac: null,
    balance_mode: 'white_box', model_adjustments: null, notes: null, status: 'draft',
    created_at: '2024-01-01', updated_at: '2024-01-01',
    encounter_monsters: [makeEntry()], total_monster_count: 2,
    resolved_entries: { 'entry-1': makeResolved() }, tally: null,
    ...overrides,
  }
}

function renderPage(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/planned-combats/:combatId/summary" element={<PlannedCombatSummaryPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

test('shows the combat name as a title when clean is not set', async () => {
  server.use(http.get(`${BASE}/monster-factory/encounters/:id`, () => HttpResponse.json(makeEncounter())))
  renderPage('/planned-combats/enc-1/summary')
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Goblin Ambush' })).toBeInTheDocument())
})

test('hides the title and uses the clean layout when clean=1', async () => {
  server.use(http.get(`${BASE}/monster-factory/encounters/:id`, () => HttpResponse.json(makeEncounter())))
  renderPage('/planned-combats/enc-1/summary?clean=1')
  await waitFor(() => expect(screen.getAllByText('Goblin', { exact: false }).length).toBeGreaterThan(0))
  expect(screen.queryByRole('heading', { name: 'Goblin Ambush' })).not.toBeInTheDocument()
  expect(document.querySelector('.pcs-page--clean')).toBeInTheDocument()
})

test('shows the party, the four meters, the allocation bar, and the entries table -- all read-only', async () => {
  server.use(http.get(`${BASE}/monster-factory/encounters/:id`, () => HttpResponse.json(makeEncounter())))
  renderPage('/planned-combats/enc-1/summary')

  await waitFor(() => expect(screen.getByRole('heading', { name: 'Party' })).toBeInTheDocument())
  expect(screen.getByText('HP allocated')).toBeInTheDocument()
  expect(screen.getByText('Monster damage / round')).toBeInTheDocument()
  expect(screen.getByText('Rounds to TPK')).toBeInTheDocument()
  expect(screen.getByText('Rounds to clear')).toBeInTheDocument()
  expect(screen.getAllByRole('table').length).toBeGreaterThanOrEqual(2)
  expect(screen.getAllByText('Goblin', { exact: false }).length).toBeGreaterThan(0)

  // Never a mutation-triggering control: no "Refresh party" button, no
  // editable number inputs anywhere on this read-only page.
  expect(screen.queryByRole('button', { name: /Refresh party/ })).not.toBeInTheDocument()
  expect(document.querySelectorAll('input').length).toBe(0)
})

test('shows a not-found message for a missing combat', async () => {
  server.use(
    http.get(`${BASE}/monster-factory/encounters/:id`, () =>
      HttpResponse.json({ error: 'ENCOUNTER_NOT_FOUND' }, { status: 404 }),
    ),
  )
  renderPage('/planned-combats/enc-1/summary')
  await waitFor(() => expect(screen.getByText('Combat not found.')).toBeInTheDocument())
})
