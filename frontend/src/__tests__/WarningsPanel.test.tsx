import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { WarningsPanel } from '../components/PlannedCombat/WarningsPanel'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { MonsterStatBlock } from '../types/monsterLibrary'
import type { ResolvedMonster, SavedEncounter, SavedEncounterMonster } from '../types/plannedCombat'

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
    id: 'entry-1', count: 1, sort_order: 0, monster_stat_block: makeMonster(),
    hp_each: null, ac_override: null, attack_bonus_override: null, name_override: null,
    damage_override: null, hp_locked: false, notes: null,
    ...overrides,
  }
}

function makeResolved(overrides: Partial<ResolvedMonster> = {}): ResolvedMonster {
  return {
    name: { value: 'Ogre', provenance: 'library' },
    hp_each: { value: 30, provenance: 'library' },
    ac: { value: 14, provenance: 'library' },
    attack_bonus: { value: 6, provenance: 'library' },
    damage_per_round: { value: 11, provenance: 'library' },
    ...overrides,
  }
}

function makeEncounter(overrides: Partial<SavedEncounter> = {}): SavedEncounter {
  return {
    id: 'enc-1', name: 'Test', gm_profile_id: 'gm-1', difficulty: 'medium',
    party_size: 4, party_avg_level: 5, party_avg_hp: 35, party_total_hp: 140,
    party_lowest_hp: 33, party_avg_ac: 15, party_nova_damage: 60, party_sustained_damage: 24,
    party_avg_attack_bonus: 6, expected_rounds: 4, expected_rounds_min: 3, expected_rounds_max: 5,
    preset_id: null, campaign_id: 'camp-1', nova_rounds: '1.0', sustained_rounds: '2.0',
    tpk_rounds: '6.0', target_player_hit_pct: 55, target_monster_hit_pct: 60, baseline_ac: null,
    balance_mode: 'white_box', model_adjustments: null, notes: null, status: 'draft',
    created_at: '2024-01-01', updated_at: '2024-01-01', encounter_monsters: [makeEntry()], total_monster_count: 1,
    resolved_entries: { 'entry-1': makeResolved() }, tally: null,
    ...overrides,
  }
}

function mockProfile(overrides: Record<string, unknown> = {}) {
  server.use(
    http.get(`${BASE}/monster-factory/profiles`, () => HttpResponse.json([{
      id: 'gm-1', name: 'Default', is_default: true,
      lethality: { one_shot_prevention_threshold: 0.6 },
      warnings: { warn_one_shot_risk: true },
      ...overrides,
    }])),
  )
}

function mockPartySummary(overrides: Record<string, unknown> = {}) {
  server.use(
    http.get(`${BASE}/campaigns/:id/combat/party-summary`, () => HttpResponse.json({
      campaign_id: 'camp-1', rule_system_slug: 'dnd_5_5e', party_size: 4, avg_level: 5,
      avg_hp: 35, total_hp: 140, lowest_hp: 33, avg_ac: 15, party_nova: 60, party_sustained: 24,
      has_complete_data: true, incomplete_characters: [],
      characters: [
        { character_id: 'c-1', character_name: 'Lado', max_hp: 33, armor_class: 15, nova_damage: 30, sustained_damage_per_round: 12, proficiency_bonus: 3, level: 5 },
        { character_id: 'c-2', character_name: 'Tom', max_hp: 40, armor_class: 16, nova_damage: 30, sustained_damage_per_round: 12, proficiency_bonus: 3, level: 5 },
      ],
      ...overrides,
    })),
  )
}

function mockDamageSources(sources: Record<string, unknown>[]) {
  server.use(http.get(`${BASE}/monster-factory/monsters/:id/damage-sources`, () => HttpResponse.json(sources)))
}

function renderPanel(encounter: SavedEncounter) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <WarningsPanel encounter={encounter} />
    </QueryClientProvider>,
  )
}

test('warns about a single damage source that could one-shot the lowest-HP character', async () => {
  mockProfile()
  mockPartySummary()
  mockDamageSources([{
    id: 1, character_id: null, monster_stat_block_id: 'm-1', name: 'Claw', kind: null,
    usage_type: 'at_will', damage_dice_count: 6, damage_die_size: 10, flat_modifier: 0,
    average_override: null, damage_type: null, range_text: null, attack_bonus: null,
    save_dc: null, save_ability: null, notes: null, sort_order: 0,
    average_damage: 31, dice_notation: '6d10',
  }])
  renderPanel(makeEncounter())
  await waitFor(() => {
    expect(screen.getByText("Claw averages 31 damage, which is 94% of Lado's 33 HP.")).toBeInTheDocument()
  })
})

test('does not warn when warn_one_shot_risk is disabled on the GM profile', async () => {
  let fetched = false
  mockProfile({ warnings: { warn_one_shot_risk: false } })
  mockPartySummary()
  server.use(
    http.get(`${BASE}/monster-factory/monsters/:id/damage-sources`, () => {
      fetched = true
      return HttpResponse.json([{
        id: 1, character_id: null, monster_stat_block_id: 'm-1', name: 'Claw', kind: null,
        usage_type: 'at_will', damage_dice_count: 6, damage_die_size: 10, flat_modifier: 0,
        average_override: null, damage_type: null, range_text: null, attack_bonus: null,
        save_dc: null, save_ability: null, notes: null, sort_order: 0,
        average_damage: 31, dice_notation: '6d10',
      }])
    }),
  )
  renderPanel(makeEncounter())
  await waitFor(() => expect(fetched).toBe(true))
  expect(screen.queryByText(/Claw averages/)).not.toBeInTheDocument()
})

test('warns about a monster entry with no damage sources', async () => {
  mockProfile()
  mockPartySummary()
  mockDamageSources([])
  renderPanel(makeEncounter({
    resolved_entries: { 'entry-1': makeResolved({ damage_per_round: { value: 0, provenance: 'library' } }) },
  }))
  await waitFor(() => {
    expect(screen.getByText('Ogre has no damage sources or an empty standard round.')).toBeInTheDocument()
  })
})

test('warns when the party has incomplete characters', async () => {
  mockProfile()
  mockPartySummary({ has_complete_data: false, incomplete_characters: ['Tom'] })
  mockDamageSources([])
  renderPanel(makeEncounter())
  await waitFor(() => {
    expect(screen.getByText('Party has incomplete characters: Tom.')).toBeInTheDocument()
  })
})

test('dismissing a warning hides it', async () => {
  mockProfile()
  mockPartySummary({ has_complete_data: false, incomplete_characters: ['Tom'] })
  mockDamageSources([])
  renderPanel(makeEncounter())
  await waitFor(() => screen.getByText('Party has incomplete characters: Tom.'))
  fireEvent.click(screen.getByLabelText('Dismiss: Party has incomplete characters: Tom.'))
  expect(screen.queryByText('Party has incomplete characters: Tom.')).not.toBeInTheDocument()
})
