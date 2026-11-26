import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { AddEntryRow } from '../components/PlannedCombat/AddEntryRow'
import { server } from '../test/server'
import { BASE } from '../test/handlers'

function renderRow() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AddEntryRow encounterId="enc-1" />
    </QueryClientProvider>,
  )
}

test('searching shows matching library monsters with a thumbnail placeholder', async () => {
  server.use(
    http.get(`${BASE}/monster-factory/monsters`, () =>
      HttpResponse.json({
        items: [{
          id: 'm-1', name: 'Goblin', creature_archetype_id: null, combat_role_archetype_id: 'role-1',
          gm_profile_id: null, is_boss: false, level_tier: 1, hp: 10, ac: 13, attack_bonus: 4, save_dc: 10,
          speed: 30, str_score: 8, dex_score: 14, con_score: 10, int_score: 10, wis_score: 8, cha_score: 8,
          damage_immunities: null, damage_resistances: null, condition_immunities: null,
          has_legendary_actions: false, legendary_action_count: 0, has_lair_actions: false,
          actions: null, legendary_actions: null, lair_actions: null, is_saved_template: true,
          external_id: 'ext-1', image_url: null, tags: [], notes: null, origin: 'manual',
          created_at: '2024-01-01', updated_at: '2024-01-01', damage_per_round: 5,
        }],
        total: 1, page: 1, per_page: 8,
      }),
    ),
  )
  renderRow()
  fireEvent.focus(screen.getByPlaceholderText('Add a monster…'))
  fireEvent.change(screen.getByPlaceholderText('Add a monster…'), { target: { value: 'gob' } })

  await waitFor(() => expect(screen.getByText('Goblin')).toBeInTheDocument())
  expect(screen.getByText('HP 10 · AC 13')).toBeInTheDocument()
})

test('selecting a library monster creates an entry for it', async () => {
  let captured: Record<string, unknown> | null = null
  server.use(
    http.get(`${BASE}/monster-factory/monsters`, () =>
      HttpResponse.json({
        items: [{
          id: 'm-1', name: 'Goblin', creature_archetype_id: null, combat_role_archetype_id: 'role-1',
          gm_profile_id: null, is_boss: false, level_tier: 1, hp: 10, ac: 13, attack_bonus: 4, save_dc: 10,
          speed: 30, str_score: 8, dex_score: 14, con_score: 10, int_score: 10, wis_score: 8, cha_score: 8,
          damage_immunities: null, damage_resistances: null, condition_immunities: null,
          has_legendary_actions: false, legendary_action_count: 0, has_lair_actions: false,
          actions: null, legendary_actions: null, lair_actions: null, is_saved_template: true,
          external_id: 'ext-1', image_url: null, tags: [], notes: null, origin: 'manual',
          created_at: '2024-01-01', updated_at: '2024-01-01', damage_per_round: 5,
        }],
        total: 1, page: 1, per_page: 8,
      }),
    ),
    http.post(`${BASE}/monster-factory/encounters/:id/entries`, async ({ request }) => {
      captured = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ entry: null, tally: null }, { status: 201 })
    }),
  )
  const user = userEvent.setup()
  renderRow()
  await user.click(screen.getByPlaceholderText('Add a monster…'))
  await waitFor(() => screen.getByText('Goblin'))
  await user.click(screen.getByText('Goblin'))

  await waitFor(() => expect(captured).toEqual({ monster_stat_block_id: 'm-1', count: 1 }))
})

test('shows a Create option for free text and opens the quick-create modal', async () => {
  server.use(
    http.get(`${BASE}/monster-factory/monsters`, () =>
      HttpResponse.json({ items: [], total: 0, page: 1, per_page: 8 }),
    ),
  )
  renderRow()
  fireEvent.focus(screen.getByPlaceholderText('Add a monster…'))
  fireEvent.change(screen.getByPlaceholderText('Add a monster…'), { target: { value: 'Bandit' } })

  await waitFor(() => screen.getByText('+ Create "Bandit"'))
  fireEvent.click(screen.getByText('+ Create "Bandit"'))

  expect(screen.getByRole('heading', { name: 'Create Monster' })).toBeInTheDocument()
  expect(screen.getByLabelText('Name')).toHaveValue('Bandit')
})
