import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { PlannedCombatPage } from '../pages/PlannedCombatPage'
import { CampaignProvider } from '../context/CampaignContext'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { SavedEncounter } from '../types/plannedCombat'

function makeEncounter(overrides: Partial<SavedEncounter> = {}): SavedEncounter {
  return {
    id: 'enc-1', name: 'Test Combat', gm_profile_id: 'gm-1', difficulty: 'medium',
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

function mockReferenceData() {
  server.use(
    http.get(`${BASE}/monster-factory/profiles`, () =>
      HttpResponse.json([{ id: 'gm-1', name: 'Default', is_default: true }]),
    ),
    http.get(`${BASE}/monster-factory/profiles/:id/presets`, () => HttpResponse.json([])),
    http.get(`${BASE}/campaigns/:id/combat/party-summary`, () =>
      HttpResponse.json({
        campaign_id: 'camp-1', rule_system_slug: 'dnd_5_5e', party_size: 0, avg_level: 1,
        avg_hp: 0, total_hp: 0, lowest_hp: 0, avg_ac: 0, party_nova: 0, party_sustained: 0,
        has_complete_data: false, incomplete_characters: [], characters: [],
      }),
    ),
    http.get(`${BASE}/monster-factory/monsters`, () =>
      HttpResponse.json({ items: [], total: 0, page: 1, per_page: 8 }),
    ),
    http.get(`${BASE}/api/v1/rule-systems`, () =>
      HttpResponse.json([{ id: 1, slug: 'dnd_5_5e', name: 'D&D 5.5e', version: '2024', is_default: true }]),
    ),
    http.get(`${BASE}/campaigns/:id`, () => HttpResponse.json({ id: 'camp-1', rule_system: null })),
  )
}

function renderPage(initialPath: string) {
  mockReferenceData()
  sessionStorage.setItem('activeCampaignId', 'camp-1')
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <CampaignProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/planned-combats/new" element={<PlannedCombatPage />} />
            <Route path="/planned-combats/:combatId" element={<PlannedCombatPage />} />
          </Routes>
        </MemoryRouter>
      </CampaignProvider>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  sessionStorage.clear()
})

test('creating a new combat posts a draft and redirects into it', async () => {
  let capturedBody: Record<string, unknown> | null = null
  server.use(
    http.post(`${BASE}/monster-factory/encounters`, async ({ request }) => {
      capturedBody = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(makeEncounter({ id: 'enc-new' }), { status: 201 })
    }),
    http.get(`${BASE}/monster-factory/encounters/:id`, () => HttpResponse.json(makeEncounter({ id: 'enc-new' }))),
  )
  renderPage('/planned-combats/new')

  await waitFor(() => expect(capturedBody).not.toBeNull())
  expect(capturedBody).toMatchObject({ name: 'New Combat', campaign_id: 'camp-1' })

  await waitFor(() => {
    expect(screen.getByLabelText('Combat name')).toHaveValue('Test Combat')
  })
})

test('shows not found when the combat fails to load', async () => {
  server.use(
    http.get(`${BASE}/monster-factory/encounters/:id`, () =>
      HttpResponse.json({ error: 'ENCOUNTER_NOT_FOUND' }, { status: 404 }),
    ),
  )
  renderPage('/planned-combats/enc-1')
  await waitFor(() => {
    expect(screen.getByText('Combat not found.')).toBeInTheDocument()
  })
})

test('renders the party strip, budget panel, and tally strip for an existing combat', async () => {
  server.use(http.get(`${BASE}/monster-factory/encounters/:id`, () => HttpResponse.json(makeEncounter())))
  renderPage('/planned-combats/enc-1')

  await waitFor(() => {
    expect(screen.getByLabelText('Combat name')).toHaveValue('Test Combat')
  })
  expect(screen.getByRole('heading', { name: 'Party' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Budget' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Entries' })).toBeInTheDocument()
})

test('editing the combat name autosaves', async () => {
  let saved: Record<string, unknown> | null = null
  server.use(
    http.get(`${BASE}/monster-factory/encounters/:id`, () => HttpResponse.json(makeEncounter())),
    http.put(`${BASE}/monster-factory/encounters/:id`, async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(makeEncounter({ name: 'Renamed Combat' }))
    }),
  )
  renderPage('/planned-combats/enc-1')
  await waitFor(() => screen.getByLabelText('Combat name'))

  fireEvent.change(screen.getByLabelText('Combat name'), { target: { value: 'Renamed Combat' } })
  await waitFor(() => expect(saved).toEqual({ name: 'Renamed Combat' }), { timeout: 2000 })
})
