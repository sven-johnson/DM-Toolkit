import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { AttachPlannedCombatModal } from '../components/MonsterFactory/AttachPlannedCombatModal'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { MonsterStatBlock } from '../types/monsterLibrary'
import type { SavedEncounter, SavedEncounterMonster } from '../types/plannedCombat'

function makeMonster(overrides: Partial<MonsterStatBlock> = {}): MonsterStatBlock {
  return {
    id: 'm-1', name: 'Ogre', creature_archetype_id: null, combat_role_archetype_id: 'role-1',
    gm_profile_id: null, is_boss: false, level_tier: 1, hp: 30, ac: 14, attack_bonus: 6, save_dc: 10,
    speed: 30, str_score: 18, dex_score: 10, con_score: 16, int_score: 8, wis_score: 8, cha_score: 8,
    damage_immunities: null, damage_resistances: null, condition_immunities: null,
    has_legendary_actions: false, legendary_action_count: 0, has_lair_actions: false,
    actions: null, legendary_actions: null, lair_actions: null, is_saved_template: true,
    external_id: 'ext-1', image_url: null, tags: [], notes: null, origin: 'manual',
    created_at: '2024-01-01', updated_at: '2024-01-01', damage_per_round: 11,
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

function makeEncounter(overrides: Partial<SavedEncounter> = {}): SavedEncounter {
  return {
    id: 'enc-1', name: 'Goblin Ambush', gm_profile_id: 'gm-1', difficulty: 'medium',
    party_size: 4, party_avg_level: 5, party_avg_hp: 35, party_total_hp: 140,
    party_lowest_hp: 28, party_avg_ac: 15, party_nova_damage: 60, party_sustained_damage: 24,
    party_avg_attack_bonus: 6, expected_rounds: 4, expected_rounds_min: 3, expected_rounds_max: 5,
    preset_id: null, campaign_id: 'camp-1', nova_rounds: '1.0', sustained_rounds: '2.0',
    tpk_rounds: '6.0', target_player_hit_pct: 55, target_monster_hit_pct: 60, baseline_ac: null,
    balance_mode: 'white_box', model_adjustments: null, notes: null, status: 'draft',
    created_at: '2024-01-01', updated_at: '2024-06-01T12:00:00',
    encounter_monsters: [makeEntry()], total_monster_count: 2, resolved_entries: {}, tally: null,
    ...overrides,
  }
}

function mockList(items: Record<string, unknown>[], total = items.length) {
  server.use(
    http.get(`${BASE}/monster-factory/encounters`, () =>
      HttpResponse.json({ items, total, page: 1, per_page: 50 }),
    ),
  )
}

function renderModal(onClose = () => {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AttachPlannedCombatModal
        sceneId="scene-1"
        campaignId="camp-1"
        queryKey={['scenes', 'storyline-1']}
        onClose={onClose}
      />
    </QueryClientProvider>,
  )
}

test('shows an empty state when there are no planned combats', async () => {
  mockList([])
  renderModal()
  await waitFor(() => {
    expect(screen.getByText('No planned combats found.')).toBeInTheDocument()
  })
})

test('typing in the search box filters by name', async () => {
  const captured: { params: URLSearchParams | null } = { params: null }
  server.use(
    http.get(`${BASE}/monster-factory/encounters`, ({ request }) => {
      captured.params = new URL(request.url).searchParams
      return HttpResponse.json({ items: [], total: 0, page: 1, per_page: 50 })
    }),
  )
  renderModal()
  await waitFor(() => expect(captured.params).not.toBeNull())

  fireEvent.change(screen.getByPlaceholderText('Search planned combats…'), { target: { value: 'Goblin' } })
  await waitFor(() => expect(captured.params?.get('name')).toBe('Goblin'))
  expect(captured.params?.get('campaign_id')).toBe('camp-1')
})

test('selecting a combat and confirming adds one enemy per entry with the attach snapshot', async () => {
  const onClose = vi.fn()
  const addedBodies: Record<string, unknown>[] = []
  mockList([{
    id: 'enc-1', name: 'Goblin Ambush', difficulty: 'medium', party_size: 4, party_avg_level: 5,
    expected_rounds: 4, total_monster_count: 2, created_at: '2024-01-01',
  }])
  server.use(
    http.get(`${BASE}/monster-factory/encounters/:id`, () => HttpResponse.json(makeEncounter({
      encounter_monsters: [
        makeEntry({ id: 'entry-1', count: 2 }),
        makeEntry({ id: 'entry-2', count: 1, name_override: 'Goblin Boss' }),
      ],
    }))),
    http.post(`${BASE}/scenes/scene-1/enemies`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      addedBodies.push(body)
      return HttpResponse.json({
        id: `enemy-${addedBodies.length}`, scene_id: 'scene-1', name: body.name,
        quantity: body.quantity, order_index: addedBodies.length - 1,
        saved_encounter_monster_id: body.saved_encounter_monster_id ?? null,
        stat_block_summary: null,
        attached_saved_encounter_id: body.attached_saved_encounter_id ?? null,
        attached_encounter_updated_at: body.attached_encounter_updated_at ?? null,
      })
    }),
  )
  renderModal(onClose)

  await waitFor(() => screen.getByText('Goblin Ambush'))
  fireEvent.click(screen.getByText('Goblin Ambush'))

  await waitFor(() => screen.getByRole('button', { name: 'Add Enemies' }))
  fireEvent.click(screen.getByRole('button', { name: 'Add Enemies' }))

  await waitFor(() => expect(addedBodies).toHaveLength(2))
  expect(addedBodies[0]).toMatchObject({
    name: 'Ogre', quantity: 2, saved_encounter_monster_id: 'entry-1',
    attached_saved_encounter_id: 'enc-1', attached_encounter_updated_at: '2024-06-01T12:00:00',
  })
  expect(addedBodies[1]).toMatchObject({
    name: 'Goblin Boss', quantity: 1, saved_encounter_monster_id: 'entry-2',
    attached_saved_encounter_id: 'enc-1', attached_encounter_updated_at: '2024-06-01T12:00:00',
  })
  await waitFor(() => expect(onClose).toHaveBeenCalled())
})
