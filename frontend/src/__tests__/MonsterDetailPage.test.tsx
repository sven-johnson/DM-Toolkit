import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { MonsterDetailPage } from '../pages/MonsterDetailPage'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { MonsterLibraryDetail } from '../types/monsterLibrary'

function makeDetail(overrides: Partial<MonsterLibraryDetail> = {}): MonsterLibraryDetail {
  return {
    id: 'm-1', name: 'Bandit', creature_archetype_id: null, combat_role_archetype_id: 'role-1',
    gm_profile_id: null, is_boss: false, level_tier: 1, hp: 11, ac: 12, attack_bonus: 3, save_dc: 10,
    speed: 30, str_score: 11, dex_score: 12, con_score: 12, int_score: 10, wis_score: 10, cha_score: 10,
    damage_immunities: null, damage_resistances: null, condition_immunities: null,
    has_legendary_actions: false, legendary_action_count: 0, has_lair_actions: false,
    actions: null, legendary_actions: null, lair_actions: null, is_saved_template: true,
    external_id: 'ext-1', image_url: null, tags: [], notes: null, origin: 'manual',
    created_at: '2024-01-01', updated_at: '2024-01-01', damage_per_round: 12.0,
    damage_sources: [], primary_turn: null, derived_actions_text: 'Scimitar. Melee Attack: +3 to hit.',
    ...overrides,
  }
}

function renderPage(id = 'm-1') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/monsters/${id}`]}>
        <Routes>
          <Route path="/monsters" element={<div>Monsters List Page</div>} />
          <Route path="/monsters/:monsterId" element={<MonsterDetailPage />} />
          <Route path="/monsters/:monsterId/edit" element={<div>Edit Monster Page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function mockDetail(detail: MonsterLibraryDetail) {
  server.use(
    http.get(`${BASE}/monster-factory/monsters/:id`, () => HttpResponse.json(detail)),
  )
}

test('shows loading state', () => {
  server.use(http.get(`${BASE}/monster-factory/monsters/:id`, () => new Promise(() => {})))
  renderPage()
  expect(screen.getByText('Loading…')).toBeInTheDocument()
})

test('shows not found when the monster does not exist', async () => {
  server.use(
    http.get(`${BASE}/monster-factory/monsters/:id`, () =>
      HttpResponse.json({ error: 'MONSTER_NOT_FOUND' }, { status: 404 }),
    ),
  )
  renderPage()
  await waitFor(() => {
    expect(screen.getByText('Monster not found.')).toBeInTheDocument()
  })
})

test('renders stat block fields', async () => {
  mockDetail(makeDetail())
  renderPage()
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Bandit' })).toBeInTheDocument()
  })
  expect(screen.getByText('11', { selector: '.msb-chip' })).toBeInTheDocument()
  expect(screen.getByText('12.0')).toBeInTheDocument()
  expect(screen.getByText('Scimitar. Melee Attack: +3 to hit.')).toBeInTheDocument()
})

test('shows BOSS badge for boss monsters', async () => {
  mockDetail(makeDetail({ is_boss: true }))
  renderPage()
  await waitFor(() => {
    expect(screen.getByText('BOSS')).toBeInTheDocument()
  })
})

test('shows Save to Library only for combat-local monsters', async () => {
  mockDetail(makeDetail({ is_saved_template: false }))
  renderPage()
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Save to Library' })).toBeInTheDocument()
  })
})

test('does not show Save to Library for already-saved monsters', async () => {
  mockDetail(makeDetail({ is_saved_template: true }))
  renderPage()
  await waitFor(() => screen.getByRole('heading', { name: 'Bandit' }))
  expect(screen.queryByRole('button', { name: 'Save to Library' })).not.toBeInTheDocument()
})

test('delete confirms then navigates to the list on success', async () => {
  const user = userEvent.setup()
  mockDetail(makeDetail())
  server.use(http.delete(`${BASE}/monster-factory/monsters/:id`, () => new HttpResponse(null, { status: 200 })))
  renderPage()
  await waitFor(() => screen.getByRole('heading', { name: 'Bandit' }))

  await user.click(screen.getByTitle('Delete monster'))
  await user.click(screen.getByRole('button', { name: 'Yes' }))

  await waitFor(() => {
    expect(screen.getByText('Monsters List Page')).toBeInTheDocument()
  })
})

test('delete shows the usage list on a 409 conflict', async () => {
  const user = userEvent.setup()
  mockDetail(makeDetail())
  server.use(
    http.delete(`${BASE}/monster-factory/monsters/:id`, () =>
      HttpResponse.json(
        { error: 'MONSTER_IN_USE', usage: [{ encounter_id: 'e-1', name: 'Ambush' }] },
        { status: 409 },
      ),
    ),
  )
  renderPage()
  await waitFor(() => screen.getByRole('heading', { name: 'Bandit' }))

  await user.click(screen.getByTitle('Delete monster'))
  await user.click(screen.getByRole('button', { name: 'Yes' }))

  await waitFor(() => {
    expect(screen.getByText(/Ambush/)).toBeInTheDocument()
  })
})

test('duplicate navigates to the new copy', async () => {
  const user = userEvent.setup()
  server.use(
    http.get(`${BASE}/monster-factory/monsters/:id`, ({ params }) =>
      HttpResponse.json(makeDetail({
        id: params.id as string,
        name: params.id === 'm-2' ? 'Bandit (copy)' : 'Bandit',
      })),
    ),
    http.post(`${BASE}/monster-factory/monsters/:id/duplicate`, () =>
      HttpResponse.json(makeDetail({ id: 'm-2', name: 'Bandit (copy)' }), { status: 201 }),
    ),
  )
  renderPage()
  await waitFor(() => screen.getByRole('heading', { name: 'Bandit' }))

  await user.click(screen.getByRole('button', { name: 'Duplicate' }))

  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Bandit (copy)' })).toBeInTheDocument()
  })
})
