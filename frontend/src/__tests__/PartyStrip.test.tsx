import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { PartyStrip } from '../components/PlannedCombat/PartyStrip'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { SavedEncounter } from '../types/plannedCombat'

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

function renderStrip(encounter: SavedEncounter) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <PartyStrip encounter={encounter} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function mockPartySummary(body: Record<string, unknown>) {
  server.use(http.get(`${BASE}/campaigns/:id/combat/party-summary`, () => HttpResponse.json(body)))
}

test('shows the green banner and character table when party data is complete', async () => {
  mockPartySummary({
    campaign_id: 'camp-1', rule_system_slug: 'dnd_5_5e', party_size: 1, avg_level: 5, avg_hp: 40,
    total_hp: 40, lowest_hp: 40, avg_ac: 16, party_nova: 30, party_sustained: 12,
    has_complete_data: true, incomplete_characters: [],
    characters: [{
      character_id: 'c-1', character_name: 'Tom', max_hp: 40, armor_class: 16,
      nova_damage: 30, sustained_damage_per_round: 12, proficiency_bonus: 3, level: 5,
    }],
  })
  renderStrip(makeEncounter())
  await waitFor(() => {
    expect(screen.getByText(/Party loaded from campaign characters/)).toBeInTheDocument()
  })
  expect(screen.getByText('Tom')).toBeInTheDocument()
  expect(screen.getByText('Lowest HP: 40')).toBeInTheDocument()
})

test('shows the amber banner with a link when some characters are incomplete', async () => {
  mockPartySummary({
    campaign_id: 'camp-1', rule_system_slug: 'dnd_5_5e', party_size: 1, avg_level: 5, avg_hp: 40,
    total_hp: 40, lowest_hp: 40, avg_ac: 16, party_nova: 0, party_sustained: 0,
    has_complete_data: false, incomplete_characters: ['Grog'],
    characters: [{
      character_id: 'c-1', character_name: 'Grog', max_hp: 40, armor_class: 16,
      nova_damage: 0, sustained_damage_per_round: 0, proficiency_bonus: 3, level: 5,
    }],
  })
  renderStrip(makeEncounter())
  await waitFor(() => {
    expect(screen.getByText(/missing combat data: Grog/)).toBeInTheDocument()
  })
  expect(screen.getByRole('link', { name: /Set up combat stats/ })).toHaveAttribute('href', '/characters')
})

test('calls refresh-party when the Refresh party button is clicked', async () => {
  mockPartySummary({
    campaign_id: 'camp-1', rule_system_slug: 'dnd_5_5e', party_size: 0, avg_level: 1, avg_hp: 0,
    total_hp: 0, lowest_hp: 0, avg_ac: 0, party_nova: 0, party_sustained: 0,
    has_complete_data: false, incomplete_characters: [], characters: [],
  })
  let refreshed = false
  server.use(
    http.post(`${BASE}/monster-factory/encounters/:id/refresh-party`, () => {
      refreshed = true
      return HttpResponse.json(makeEncounter())
    }),
  )
  renderStrip(makeEncounter())
  await waitFor(() => screen.getByRole('button', { name: 'Refresh party' }))
  fireEvent.click(screen.getByRole('button', { name: 'Refresh party' }))
  await waitFor(() => expect(refreshed).toBe(true))
})

test('renders manual override inputs when the combat has no campaign', async () => {
  let capturedBody: Record<string, unknown> | null = null
  server.use(
    http.put(`${BASE}/monster-factory/encounters/:id`, async ({ request }) => {
      capturedBody = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(makeEncounter({ campaign_id: null }))
    }),
  )
  renderStrip(makeEncounter({ campaign_id: null }))
  expect(screen.getByText(/enter party values manually/)).toBeInTheDocument()

  const totalHpInput = screen.getByLabelText('Total HP')
  fireEvent.change(totalHpInput, { target: { value: '200' } })

  await waitFor(() => expect(capturedBody).not.toBeNull(), { timeout: 2000 })
  expect(capturedBody).toMatchObject({ party_total_hp: 200 })
})
