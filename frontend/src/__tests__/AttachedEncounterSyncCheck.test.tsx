import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { AttachedEncounterSyncCheck } from '../components/MonsterFactory/AttachedEncounterSyncCheck'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { SceneEnemy } from '../types'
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

function makeEnemy(overrides: Partial<SceneEnemy> = {}): SceneEnemy {
  return {
    id: 'enemy-1', scene_id: 'scene-1', name: 'Ogre', quantity: 2, order_index: 0,
    saved_encounter_monster_id: 'entry-1', stat_block_summary: null,
    attached_saved_encounter_id: 'enc-1', attached_encounter_updated_at: '2024-06-01T12:00:00',
    ...overrides,
  }
}

function renderCheck(enemies: SceneEnemy[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AttachedEncounterSyncCheck
        sceneId="scene-1"
        queryKey={['scenes', 'storyline-1']}
        encounterId="enc-1"
        enemies={enemies}
      />
    </QueryClientProvider>,
  )
}

test('shows nothing when the attached combat has not changed since', async () => {
  server.use(
    http.get(`${BASE}/monster-factory/encounters/:id`, () =>
      HttpResponse.json(makeEncounter({ updated_at: '2024-06-01T12:00:00' })),
    ),
  )
  renderCheck([makeEnemy({ attached_encounter_updated_at: '2024-06-01T12:00:00' })])
  await waitFor(() => {
    expect(screen.queryByText(/changed since it was attached/)).not.toBeInTheDocument()
  })
})

test('shows the resync badge when the attached combat changed since', async () => {
  server.use(
    http.get(`${BASE}/monster-factory/encounters/:id`, () =>
      HttpResponse.json(makeEncounter({ updated_at: '2024-07-01T00:00:00' })),
    ),
  )
  renderCheck([makeEnemy({ attached_encounter_updated_at: '2024-06-01T12:00:00' })])
  await waitFor(() => {
    expect(screen.getByText('"Goblin Ambush" changed since it was attached.')).toBeInTheDocument()
  })
  expect(screen.getByRole('button', { name: 'Resync enemies' })).toBeInTheDocument()
})

test('clicking Resync enemies deletes the old rows and re-adds fresh ones, never automatically', async () => {
  const deletedIds: string[] = []
  const addedBodies: Record<string, unknown>[] = []
  server.use(
    http.get(`${BASE}/monster-factory/encounters/:id`, () =>
      HttpResponse.json(makeEncounter({
        updated_at: '2024-07-01T00:00:00',
        encounter_monsters: [makeEntry({ id: 'entry-2', count: 3, name_override: 'Goblin Boss' })],
      })),
    ),
    http.delete(`${BASE}/scenes/scene-1/enemies/:enemyId`, ({ params }) => {
      deletedIds.push(params.enemyId as string)
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${BASE}/scenes/scene-1/enemies`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      addedBodies.push(body)
      return HttpResponse.json({
        id: 'enemy-new', scene_id: 'scene-1', name: body.name, quantity: body.quantity,
        order_index: 0, saved_encounter_monster_id: body.saved_encounter_monster_id ?? null,
        stat_block_summary: null,
        attached_saved_encounter_id: body.attached_saved_encounter_id ?? null,
        attached_encounter_updated_at: body.attached_encounter_updated_at ?? null,
      })
    }),
  )
  renderCheck([
    makeEnemy({ id: 'enemy-1' }),
    makeEnemy({ id: 'enemy-2' }),
  ])

  await waitFor(() => screen.getByRole('button', { name: 'Resync enemies' }))
  // Never resyncs on its own -- nothing was deleted or added before the click.
  expect(deletedIds).toHaveLength(0)
  expect(addedBodies).toHaveLength(0)

  fireEvent.click(screen.getByRole('button', { name: 'Resync enemies' }))

  await waitFor(() => expect(deletedIds.sort()).toEqual(['enemy-1', 'enemy-2']))
  await waitFor(() => expect(addedBodies).toHaveLength(1))
  expect(addedBodies[0]).toMatchObject({
    name: 'Goblin Boss', quantity: 3, saved_encounter_monster_id: 'entry-2',
    attached_saved_encounter_id: 'enc-1', attached_encounter_updated_at: '2024-07-01T00:00:00',
  })
})
