import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { QuickCreateMonsterModal } from '../components/PlannedCombat/QuickCreateMonsterModal'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { MonsterStatBlock } from '../types/monsterLibrary'

function makeMonster(overrides: Partial<MonsterStatBlock> = {}): MonsterStatBlock {
  return {
    id: 'm-new', name: 'Bandit', creature_archetype_id: null, combat_role_archetype_id: 'role-1',
    gm_profile_id: null, is_boss: false, level_tier: 1, hp: 10, ac: 13, attack_bonus: 3, save_dc: 10,
    speed: 30, str_score: 10, dex_score: 10, con_score: 10, int_score: 10, wis_score: 10, cha_score: 10,
    damage_immunities: null, damage_resistances: null, condition_immunities: null,
    has_legendary_actions: false, legendary_action_count: 0, has_lair_actions: false,
    actions: null, legendary_actions: null, lair_actions: null, is_saved_template: false,
    external_id: 'ext-1', image_url: null, tags: [], notes: null, origin: 'manual',
    created_at: '2024-01-01', updated_at: '2024-01-01', damage_per_round: null,
    ...overrides,
  }
}

function mockReferenceData() {
  server.use(
    http.get(`${BASE}/monster-factory/profiles`, () => HttpResponse.json([])),
    http.get(`${BASE}/monster-factory/name-suggestions`, () => HttpResponse.json([])),
  )
}

function renderModal(onClose = () => {}) {
  mockReferenceData()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <QuickCreateMonsterModal encounterId="enc-1" initialName="Bandit" onClose={onClose} />
    </QueryClientProvider>,
  )
}

test('prefills the name and creates the entry with an inline monster', async () => {
  let captured: Record<string, unknown> | null = null
  server.use(
    http.post(`${BASE}/monster-factory/encounters/:id/entries`, async ({ request }) => {
      captured = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ entry: { monster_stat_block: makeMonster() }, tally: null }, { status: 201 })
    }),
  )
  renderModal()
  expect(screen.getByLabelText('Name')).toHaveValue('Bandit')

  fireEvent.click(screen.getByRole('button', { name: 'Create and add damage source' }))

  await waitFor(() => expect(captured).not.toBeNull())
  expect(captured).toMatchObject({
    inline_monster: { name: 'Bandit', hp: 10, ac: 13, attack_bonus: 3 },
    count: 1,
  })
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: /Damage Source/i })).toBeInTheDocument()
  })
})

test('closing the damage-source step closes the whole modal', async () => {
  const onClose = vi.fn()
  server.use(
    http.post(`${BASE}/monster-factory/encounters/:id/entries`, () =>
      HttpResponse.json({ entry: { monster_stat_block: makeMonster() }, tally: null }, { status: 201 }),
    ),
  )
  renderModal(onClose)
  fireEvent.click(screen.getByRole('button', { name: 'Create and add damage source' }))
  await waitFor(() => screen.getByRole('heading', { name: /Damage Source/i }))

  fireEvent.click(screen.getByLabelText('Close'))
  expect(onClose).toHaveBeenCalled()
})

test('Cancel on the basics step closes without creating anything', () => {
  const onClose = vi.fn()
  renderModal(onClose)
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onClose).toHaveBeenCalled()
})
