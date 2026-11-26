import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { MonsterEditorPage } from '../pages/MonsterEditorPage'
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
    external_id: 'ext-1', image_url: null, tags: ['humanoid'], notes: null, origin: 'manual',
    created_at: '2024-01-01', updated_at: '2024-01-01', damage_per_round: null,
    damage_sources: [], primary_turn: null, derived_actions_text: '',
    ...overrides,
  }
}

function mockReferenceData() {
  server.use(
    http.get(`${BASE}/monster-factory/creature-archetypes`, () => HttpResponse.json([])),
    http.get(`${BASE}/monster-factory/combat-roles`, () => HttpResponse.json([])),
    http.get(`${BASE}/monster-factory/name-suggestions`, () => HttpResponse.json([])),
  )
}

function renderCreate() {
  mockReferenceData()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/monsters/new']}>
        <Routes>
          <Route path="/monsters" element={<div>Monsters List Page</div>} />
          <Route path="/monsters/new" element={<MonsterEditorPage />} />
          <Route path="/monsters/:monsterId/edit" element={<MonsterEditorPage />} />
          <Route path="/monsters/:monsterId" element={<div>Monster Detail Page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function renderEdit(detail: MonsterLibraryDetail) {
  mockReferenceData()
  server.use(
    http.get(`${BASE}/monster-factory/monsters/:id`, () => HttpResponse.json(detail)),
    http.get(`${BASE}/monster-factory/monsters/:id/damage-sources`, () => HttpResponse.json([])),
    http.get(`${BASE}/monster-factory/monsters/:id/turns`, () => HttpResponse.json([])),
  )
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/monsters/${detail.id}/edit`]}>
        <Routes>
          <Route path="/monsters" element={<div>Monsters List Page</div>} />
          <Route path="/monsters/new" element={<MonsterEditorPage />} />
          <Route path="/monsters/:monsterId/edit" element={<MonsterEditorPage />} />
          <Route path="/monsters/:monsterId" element={<div>Monster Detail Page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

test('new monster form starts blank with create defaults', () => {
  renderCreate()
  expect(screen.getByRole('heading', { name: 'New Monster' })).toBeInTheDocument()
  expect(screen.getByLabelText('Name')).toHaveValue('')
  expect(screen.getByRole('button', { name: 'Create Monster' })).toBeDisabled()
})

test('damage sources and standard round are disabled until the monster is saved', () => {
  renderCreate()
  expect(screen.getByText(/Save the monster first to add damage sources/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Upload Image' })).toBeDisabled()
})

test('submitting the create form posts the payload and navigates to the editor', async () => {
  const user = userEvent.setup()
  let capturedBody: Record<string, unknown> | null = null
  renderCreate()
  server.use(
    http.post(`${BASE}/monster-factory/monsters`, async ({ request }) => {
      capturedBody = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(makeDetail({ id: 'm-new', name: capturedBody.name as string }), { status: 201 })
    }),
    // The page re-mounts in edit mode after navigating to the new monster's id.
    http.get(`${BASE}/monster-factory/monsters/:id`, () =>
      HttpResponse.json(makeDetail({ id: 'm-new', name: 'Fresh Goblin' })),
    ),
    http.get(`${BASE}/monster-factory/monsters/:id/damage-sources`, () => HttpResponse.json([])),
    http.get(`${BASE}/monster-factory/monsters/:id/turns`, () => HttpResponse.json([])),
  )

  await user.type(screen.getByLabelText('Name'), 'Fresh Goblin')
  const hpInput = screen.getByLabelText('HP')
  await user.clear(hpInput)
  await user.type(hpInput, '7')
  await user.click(screen.getByRole('button', { name: 'Create Monster' }))

  await waitFor(() => expect(capturedBody).not.toBeNull())
  expect(capturedBody).toMatchObject({ name: 'Fresh Goblin', hp: 7 })
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Edit Monster' })).toBeInTheDocument()
  })
})

test('editing prefills the form from the fetched monster', async () => {
  renderEdit(makeDetail())
  await waitFor(() => {
    expect(screen.getByLabelText('Name')).toHaveValue('Bandit')
  })
  expect(screen.getByLabelText('HP')).toHaveValue(11)
  expect(screen.getByLabelText('AC')).toHaveValue(12)
  expect(screen.getByDisplayValue('humanoid')).toBeInTheDocument()
})

test('editing shows the damage sources and standard round sections', async () => {
  renderEdit(makeDetail())
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Damage Sources', level: 2 })).toBeInTheDocument()
  })
  expect(screen.getByRole('heading', { name: 'Standard Round', level: 2 })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Upload Image' })).not.toBeDisabled()
})

test('submitting edits puts the updated payload', async () => {
  const user = userEvent.setup()
  let capturedBody: Record<string, unknown> | null = null
  renderEdit(makeDetail())
  await waitFor(() => screen.getByDisplayValue('Bandit'))

  server.use(
    http.put(`${BASE}/monster-factory/monsters/:id`, async ({ request }) => {
      capturedBody = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(makeDetail({ name: capturedBody.name as string }))
    }),
  )

  const nameInput = screen.getByLabelText('Name')
  await user.clear(nameInput)
  await user.type(nameInput, 'Bandit Captain')
  await user.click(screen.getByRole('button', { name: 'Save Changes' }))

  await waitFor(() => expect(capturedBody).not.toBeNull())
  expect(capturedBody).toMatchObject({ name: 'Bandit Captain' })
  await waitFor(() => {
    expect(screen.getByText('Monster Detail Page')).toBeInTheDocument()
  })
})
