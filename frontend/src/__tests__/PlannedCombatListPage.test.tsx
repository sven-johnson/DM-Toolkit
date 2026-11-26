import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { PlannedCombatListPage } from '../pages/PlannedCombatListPage'
import { CampaignProvider } from '../context/CampaignContext'
import { server } from '../test/server'
import { BASE } from '../test/handlers'

function mockReferenceData() {
  server.use(
    http.get(`${BASE}/monster-factory/profiles`, () => HttpResponse.json([])),
  )
}

function renderPage() {
  mockReferenceData()
  sessionStorage.setItem('activeCampaignId', 'camp-1')
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <CampaignProvider>
        <MemoryRouter initialEntries={['/planned-combats']}>
          <Routes>
            <Route path="/planned-combats" element={<PlannedCombatListPage />} />
            <Route path="/planned-combats/new" element={<div>New Combat Page</div>} />
            <Route path="/planned-combats/:id" element={<div>Combat Detail Page</div>} />
          </Routes>
        </MemoryRouter>
      </CampaignProvider>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  sessionStorage.clear()
})

function mockList(items: Record<string, unknown>[], total = items.length) {
  server.use(
    http.get(`${BASE}/monster-factory/encounters`, () =>
      HttpResponse.json({ items, total, page: 1, per_page: 20 }),
    ),
  )
}

test('shows an empty state when there are no planned combats', async () => {
  mockList([])
  renderPage()
  await waitFor(() => {
    expect(screen.getByText(/No planned combats yet/)).toBeInTheDocument()
  })
})

test('renders a card per combat with its summary stats', async () => {
  mockList([{
    id: 'enc-1', name: 'Goblin Ambush', difficulty: 'medium', party_size: 4, party_avg_level: 5,
    expected_rounds: 4, total_monster_count: 3, created_at: '2024-01-01',
  }])
  renderPage()
  await waitFor(() => screen.getByText('Goblin Ambush'))
  expect(screen.getByText(/3 monsters · ~4 rounds · party 4 \(avg lvl 5\)/)).toBeInTheDocument()
})

test('clicking a card navigates to its detail page', async () => {
  const user = userEvent.setup()
  mockList([{
    id: 'enc-1', name: 'Goblin Ambush', difficulty: 'medium', party_size: 4, party_avg_level: 5,
    expected_rounds: 4, total_monster_count: 3, created_at: '2024-01-01',
  }])
  renderPage()
  await waitFor(() => screen.getByText('Goblin Ambush'))
  await user.click(screen.getByText('Goblin Ambush'))
  await waitFor(() => expect(screen.getByText('Combat Detail Page')).toBeInTheDocument())
})

test('New Combat button navigates to the create route', async () => {
  mockList([])
  renderPage()
  await waitFor(() => screen.getByText(/No planned combats yet/))
  fireEvent.click(screen.getByRole('button', { name: '+ New Combat' }))
  await waitFor(() => expect(screen.getByText('New Combat Page')).toBeInTheDocument())
})

test('Quickstart button opens the wizard', async () => {
  mockList([])
  server.use(
    http.get(`${BASE}/monster-factory/encounter-templates`, () => HttpResponse.json([])),
    http.get(`${BASE}/monster-factory/profiles/:id/presets`, () => HttpResponse.json([])),
    http.get(`${BASE}/campaigns/:id/combat/party-summary`, () => HttpResponse.json({
      campaign_id: 'camp-1', rule_system_slug: 'dnd_5_5e', party_size: 0, avg_level: 1,
      avg_hp: 0, total_hp: 0, lowest_hp: 0, avg_ac: 0, party_nova: 0, party_sustained: 0,
      has_complete_data: false, incomplete_characters: [], characters: [],
    })),
  )
  renderPage()
  await waitFor(() => screen.getByText(/No planned combats yet/))
  fireEvent.click(screen.getByRole('button', { name: 'Quickstart' }))
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Quickstart' })).toBeInTheDocument())
})
