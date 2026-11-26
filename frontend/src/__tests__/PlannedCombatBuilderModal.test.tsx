import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { PlannedCombatBuilderModal } from '../components/MonsterFactory/PlannedCombatBuilderModal'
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
    id: 'enc-1', name: 'New Combat', gm_profile_id: 'gm-1', difficulty: 'medium',
    party_size: 4, party_avg_level: 5, party_avg_hp: 35, party_total_hp: 140,
    party_lowest_hp: 28, party_avg_ac: 15, party_nova_damage: 60, party_sustained_damage: 24,
    party_avg_attack_bonus: 6, expected_rounds: 4, expected_rounds_min: 3, expected_rounds_max: 5,
    preset_id: null, campaign_id: 'camp-1', nova_rounds: '1.0', sustained_rounds: '2.0',
    tpk_rounds: '6.0', target_player_hit_pct: 55, target_monster_hit_pct: 60, baseline_ac: null,
    balance_mode: 'white_box', model_adjustments: null, notes: null, status: 'draft',
    created_at: '2024-01-01', updated_at: '2024-01-01T00:00:00', encounter_monsters: [],
    total_monster_count: 0, resolved_entries: {}, tally: null,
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
    http.get(`${BASE}/api/v1/rule-systems/:id/hit-chance`, () => HttpResponse.json({ hit_chance: 0.5 })),
    http.get(`${BASE}/monster-factory/monsters/:id/damage-sources`, () => HttpResponse.json([])),
  )
}

function renderModal(onClose = () => {}) {
  mockReferenceData()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <PlannedCombatBuilderModal
          sceneId="scene-1"
          campaignId="camp-1"
          queryKey={['scenes', 'storyline-1']}
          onClose={onClose}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

test('creates a blank combat scoped to the campaign on mount and renders the builder', async () => {
  let capturedBody: Record<string, unknown> | null = null
  server.use(
    http.post(`${BASE}/monster-factory/encounters`, async ({ request }) => {
      capturedBody = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(makeEncounter({ id: 'enc-new' }), { status: 201 })
    }),
    http.get(`${BASE}/monster-factory/encounters/:id`, () => HttpResponse.json(makeEncounter({ id: 'enc-new' }))),
  )
  renderModal()

  await waitFor(() => expect(capturedBody).not.toBeNull())
  expect(capturedBody).toMatchObject({ name: 'New Combat', campaign_id: 'camp-1' })

  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Entries' })).toBeInTheDocument()
  })
  expect(screen.getByRole('button', { name: 'Save and add to scene' })).toBeInTheDocument()
})

test('Save and add to scene adds one enemy per entry with the attached-combat snapshot', async () => {
  const onClose = vi.fn()
  const addedBodies: Record<string, unknown>[] = []
  server.use(
    http.post(`${BASE}/monster-factory/encounters`, () =>
      HttpResponse.json(makeEncounter({ id: 'enc-new' }), { status: 201 }),
    ),
    http.get(`${BASE}/monster-factory/encounters/:id`, () =>
      HttpResponse.json(makeEncounter({
        id: 'enc-new',
        updated_at: '2024-06-01T12:00:00',
        encounter_monsters: [
          makeEntry({ id: 'entry-1', count: 2 }),
          makeEntry({ id: 'entry-2', count: 1, name_override: 'Big Ogre' }),
        ],
        total_monster_count: 3,
      })),
    ),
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

  await waitFor(() => screen.getByRole('button', { name: 'Save and add to scene' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save and add to scene' }))

  await waitFor(() => expect(addedBodies).toHaveLength(2))
  expect(addedBodies[0]).toMatchObject({
    name: 'Ogre', quantity: 2, saved_encounter_monster_id: 'entry-1',
    attached_saved_encounter_id: 'enc-new', attached_encounter_updated_at: '2024-06-01T12:00:00',
  })
  expect(addedBodies[1]).toMatchObject({
    name: 'Big Ogre', quantity: 1, saved_encounter_monster_id: 'entry-2',
    attached_saved_encounter_id: 'enc-new', attached_encounter_updated_at: '2024-06-01T12:00:00',
  })
  await waitFor(() => expect(onClose).toHaveBeenCalled())
})
