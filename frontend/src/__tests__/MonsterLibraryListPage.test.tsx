import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { MonsterLibraryListPage } from '../pages/MonsterLibraryListPage'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { MonsterStatBlock } from '../types/monsterLibrary'

function makeMonster(overrides: Partial<MonsterStatBlock> = {}): MonsterStatBlock {
  return {
    id: 'm-1', name: 'Goblin', creature_archetype_id: null, combat_role_archetype_id: 'role-1',
    gm_profile_id: null, is_boss: false, level_tier: 1, hp: 10, ac: 13, attack_bonus: 4, save_dc: 10,
    speed: 30, str_score: 8, dex_score: 14, con_score: 10, int_score: 10, wis_score: 8, cha_score: 8,
    damage_immunities: null, damage_resistances: null, condition_immunities: null,
    has_legendary_actions: false, legendary_action_count: 0, has_lair_actions: false,
    actions: null, legendary_actions: null, lair_actions: null, is_saved_template: true,
    external_id: 'ext-1', image_url: null, tags: ['humanoid'], notes: null, origin: 'manual',
    created_at: '2024-01-01', updated_at: '2024-01-01', damage_per_round: 6.5,
    ...overrides,
  }
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/monsters']}>
        <Routes>
          <Route path="/monsters" element={<MonsterLibraryListPage />} />
          <Route path="/monsters/new" element={<div>New Monster Page</div>} />
          <Route path="/monsters/:id" element={<div>Monster Detail Page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function mockList(items: MonsterStatBlock[], total = items.length) {
  server.use(
    http.get(`${BASE}/monster-factory/monsters`, () =>
      HttpResponse.json({ items, total, page: 1, per_page: 20 }),
    ),
  )
}

test('shows loading state', () => {
  server.use(http.get(`${BASE}/monster-factory/monsters`, () => new Promise(() => {})))
  renderPage()
  expect(screen.getByText('Loading…')).toBeInTheDocument()
})

test('shows empty state when there are no monsters', async () => {
  mockList([])
  renderPage()
  await waitFor(() => {
    expect(screen.getByText(/No monsters yet/)).toBeInTheDocument()
  })
})

test('renders a card per monster with name, tags, HP, AC, and damage per round', async () => {
  mockList([makeMonster()])
  renderPage()
  await waitFor(() => {
    expect(screen.getByText('Goblin')).toBeInTheDocument()
  })
  expect(screen.getByText('humanoid')).toBeInTheDocument()
  expect(screen.getByText('HP 10')).toBeInTheDocument()
  expect(screen.getByText('AC 13')).toBeInTheDocument()
  expect(screen.getByText('6.5 dmg/round')).toBeInTheDocument()
})

test('shows "No damage defined" when the monster has no primary turn', async () => {
  mockList([makeMonster({ damage_per_round: null })])
  renderPage()
  await waitFor(() => {
    expect(screen.getByText('No damage defined')).toBeInTheDocument()
  })
})

test('shows a Local badge for combat-local (non-saved) monsters', async () => {
  mockList([makeMonster({ is_saved_template: false })])
  renderPage()
  await waitFor(() => {
    expect(screen.getByText('Local')).toBeInTheDocument()
  })
})

test('card links to the monster detail page', async () => {
  const user = userEvent.setup()
  mockList([makeMonster()])
  renderPage()
  await waitFor(() => screen.getByText('Goblin'))
  await user.click(screen.getByRole('link', { name: /Goblin/ }))
  await waitFor(() => {
    expect(screen.getByText('Monster Detail Page')).toBeInTheDocument()
  })
})

test('New Monster button navigates to the editor', async () => {
  const user = userEvent.setup()
  mockList([])
  renderPage()
  await waitFor(() => screen.getByText(/No monsters yet/))
  await user.click(screen.getByRole('button', { name: '+ New Monster' }))
  await waitFor(() => {
    expect(screen.getByText('New Monster Page')).toBeInTheDocument()
  })
})

test('search input re-queries with the q filter', async () => {
  const user = userEvent.setup()
  let lastQ: string | null = null
  server.use(
    http.get(`${BASE}/monster-factory/monsters`, ({ request }) => {
      lastQ = new URL(request.url).searchParams.get('q')
      return HttpResponse.json({ items: [], total: 0, page: 1, per_page: 20 })
    }),
  )
  renderPage()
  await waitFor(() => screen.getByText(/No monsters yet/))
  await user.type(screen.getByPlaceholderText('Search monsters…'), 'gob')
  await waitFor(() => expect(lastQ).toBe('gob'))
})

test('pagination shows the range and disables Prev on the first page', async () => {
  const items = Array.from({ length: 20 }, (_, i) => makeMonster({ id: `m-${i}`, name: `Mon ${i}` }))
  mockList(items, 45)
  renderPage()
  await waitFor(() => screen.getByText('Mon 0'))
  expect(screen.getByText('Showing 1–20 of 45')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '← Prev' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Next →' })).not.toBeDisabled()
})
