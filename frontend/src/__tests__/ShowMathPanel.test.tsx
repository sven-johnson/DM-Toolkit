import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { ShowMathPanel } from '../components/PlannedCombat/ShowMathPanel'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { ResolvedMonster, SavedEncounter, SavedEncounterMonster } from '../types/plannedCombat'
import type { MonsterStatBlock } from '../types/monsterLibrary'

function makeMonster(overrides: Partial<MonsterStatBlock> = {}): MonsterStatBlock {
  return {
    id: 'm-1', name: 'Goblin', creature_archetype_id: null, combat_role_archetype_id: 'role-1',
    gm_profile_id: null, is_boss: false, level_tier: 1, hp: 10, ac: 13, attack_bonus: 4, save_dc: 10,
    speed: 30, str_score: 10, dex_score: 14, con_score: 10, int_score: 8, wis_score: 8, cha_score: 8,
    damage_immunities: null, damage_resistances: null, condition_immunities: null,
    has_legendary_actions: false, legendary_action_count: 0, has_lair_actions: false,
    actions: null, legendary_actions: null, lair_actions: null, is_saved_template: true,
    external_id: 'ext-1', image_url: null, tags: [], notes: null, origin: 'manual',
    created_at: '2024-01-01', updated_at: '2024-01-01', damage_per_round: 12.5,
    ...overrides,
  }
}

function makeEntry(overrides: Partial<SavedEncounterMonster> = {}): SavedEncounterMonster {
  return {
    id: 'entry-1', count: 3, sort_order: 0, monster_stat_block: makeMonster(),
    hp_each: null, ac_override: null, attack_bonus_override: null, name_override: null,
    damage_override: null, hp_locked: false, notes: null,
    ...overrides,
  }
}

function makeResolved(overrides: Partial<ResolvedMonster> = {}): ResolvedMonster {
  return {
    name: { value: 'Goblin', provenance: 'library' },
    hp_each: { value: 10, provenance: 'library' },
    ac: { value: 13, provenance: 'library' },
    attack_bonus: { value: 4, provenance: 'library' },
    damage_per_round: { value: 12.5, provenance: 'library' },
    ...overrides,
  }
}

function makeEncounter(overrides: Partial<SavedEncounter> = {}): SavedEncounter {
  return {
    id: 'enc-1', name: 'Test Combat', gm_profile_id: 'gm-1', difficulty: 'medium',
    party_size: 4, party_avg_level: 5, party_avg_hp: 35, party_total_hp: 163,
    party_lowest_hp: 28, party_avg_ac: 15, party_nova_damage: 106.5, party_sustained_damage: 48,
    party_avg_attack_bonus: 6, expected_rounds: 4, expected_rounds_min: 3, expected_rounds_max: 5,
    preset_id: null, campaign_id: 'camp-1', nova_rounds: '2.0', sustained_rounds: '3.0',
    tpk_rounds: '3.0', target_player_hit_pct: 55, target_monster_hit_pct: 60, baseline_ac: null,
    balance_mode: 'white_box', model_adjustments: null, notes: null, status: 'draft',
    created_at: '2024-01-01', updated_at: '2024-01-01',
    encounter_monsters: [makeEntry({ id: 'entry-1' }), makeEntry({
      id: 'entry-2', count: 1,
      monster_stat_block: makeMonster({ id: 'm-2', name: 'Goblin Boss', attack_bonus: 5, damage_per_round: 18 }),
    })],
    total_monster_count: 4,
    resolved_entries: {
      'entry-1': makeResolved(),
      'entry-2': makeResolved({
        name: { value: 'Goblin Boss', provenance: 'library' },
        attack_bonus: { value: 5, provenance: 'library' },
        damage_per_round: { value: 18, provenance: 'library' },
      }),
    },
    tally: null,
    ...overrides,
  }
}

function mockReferenceData(showMath = false) {
  server.use(
    http.get(`${BASE}/monster-factory/profiles`, () =>
      HttpResponse.json([{ id: 'gm-1', name: 'Default', is_default: true, warnings: { show_math: showMath } }]),
    ),
    http.get(`${BASE}/campaigns/:id`, () => HttpResponse.json({ id: 'camp-1', rule_system: { id: 1 } })),
    http.get(`${BASE}/api/v1/rule-systems`, () =>
      HttpResponse.json([{ id: 1, slug: 'dnd_5_5e', name: 'D&D 5.5e', version: '2024', is_default: true }]),
    ),
    http.get(`${BASE}/api/v1/rule-systems/:id/hit-chance`, () => HttpResponse.json({ hit_chance: 0.65 })),
  )
}

function renderPanel(encounter: SavedEncounter, showMath = false) {
  mockReferenceData(showMath)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <ShowMathPanel encounter={encounter} gmProfileId="gm-1" />
    </QueryClientProvider>,
  )
}

test('is collapsed by default when the GM profile has show_math off', async () => {
  renderPanel(makeEncounter(), false)
  await waitFor(() => screen.getByRole('button', { name: /Show the math/ }))
  expect(screen.queryByText(/HP budget:/)).not.toBeInTheDocument()
})

test('is expanded by default when the GM profile has show_math on', async () => {
  renderPanel(makeEncounter(), true)
  await waitFor(() => expect(screen.getByText(/HP budget:/)).toBeInTheDocument())
})

function stepTexts(): string[] {
  return Array.from(document.querySelectorAll('.pcb-show-math-step')).map((el) => el.textContent ?? '')
}

test('renders the four formatted steps with real, substituted numbers', async () => {
  renderPanel(makeEncounter())
  fireEvent.click(screen.getByRole('button', { name: /Show the math/ }))

  await waitFor(() => expect(stepTexts().length).toBe(4))
  const [hpBudget, damageBudget, monsterDamage, roundsToTpk] = stepTexts()

  // hp_budget = 2.0*106.5 + 3.0*48 = 357.0
  expect(hpBudget).toMatch(/HP budget: 2\.0 nova rounds × 106\.5 \+ 3\.0 sustained rounds × 48\.0 = 357\.0/)
  // damage_budget_per_round = 163 / 3.0 = 54.3
  expect(damageBudget).toMatch(/Damage budget: party HP 163\.0 \/ 3\.0 rounds to TPK = 54\.3/)
  // monster_damage_per_round = 3 * 12.5 + 1 * 18 = 55.5
  expect(monsterDamage).toMatch(/Monster damage now: 3 × 12\.5 \+ 1 × 18\.0 = 55\.5/)
  // rounds_to_tpk_current = 163 / 55.5 = 2.9
  expect(roundsToTpk).toMatch(/Rounds to TPK now: 163\.0 \/ 55\.5 = 2\.9/)
})

test('shows the hit-chance-adjusted informational line, labeled, alongside the all-hit numbers', async () => {
  renderPanel(makeEncounter())
  fireEvent.click(screen.getByRole('button', { name: /Show the math/ }))

  await waitFor(() => {
    expect(document.querySelector('.pcb-show-math-hitchance')?.textContent).toMatch(/monster hit chance/)
  })
  const text = document.querySelector('.pcb-show-math-hitchance')?.textContent ?? ''
  expect(text).toMatch(/if the numbers all hit versus expected with hit chance/i)
  // expected_damage_per_round = 55.5 * 0.65 = 36.075 -> 36.1
  expect(text).toMatch(/36\.1/)
  expect(text).toMatch(/monster hit chance 65%/)
})
