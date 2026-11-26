import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { EntryRow } from '../components/PlannedCombat/EntryRow'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { MonsterStatBlock } from '../types/monsterLibrary'
import type { ResolvedMonster, SavedEncounterMonster } from '../types/plannedCombat'
import type { PerEntryTally } from '../lib/combatBudget'

function makeMonster(overrides: Partial<MonsterStatBlock> = {}): MonsterStatBlock {
  return {
    id: 'm-1', name: 'Goblin', creature_archetype_id: null, combat_role_archetype_id: 'role-1',
    gm_profile_id: null, is_boss: false, level_tier: 1, hp: 10, ac: 13, attack_bonus: 4, save_dc: 10,
    speed: 30, str_score: 8, dex_score: 14, con_score: 10, int_score: 10, wis_score: 8, cha_score: 8,
    damage_immunities: null, damage_resistances: null, condition_immunities: null,
    has_legendary_actions: false, legendary_action_count: 0, has_lair_actions: false,
    actions: null, legendary_actions: null, lair_actions: null, is_saved_template: true,
    external_id: 'ext-1', image_url: null, tags: [], notes: null, origin: 'manual',
    created_at: '2024-01-01', updated_at: '2024-01-01', damage_per_round: 5,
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

function makeResolved(overrides: Partial<ResolvedMonster> = {}): ResolvedMonster {
  return {
    name: { value: 'Goblin', provenance: 'library' },
    hp_each: { value: 10, provenance: 'library' },
    ac: { value: 13, provenance: 'library' },
    attack_bonus: { value: 4, provenance: 'library' },
    damage_per_round: { value: 5, provenance: 'library' },
    ...overrides,
  }
}

function renderRow(props: Partial<Parameters<typeof EntryRow>[0]> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const defaults = {
    encounterId: 'enc-1',
    entry: makeEntry(),
    resolved: makeResolved(),
    perEntryTally: { group_hp: 20, hp_share_pct: 50, group_damage: 10, damage_per_hp: 0.5 } as PerEntryTally,
    hpBudget: 40,
    ruleSystemId: null,
    partyAvgAttackBonus: 6,
    partyAvgAc: 15,
    targetPlayerHitPct: 55,
    targetMonsterHitPct: 60,
  }
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <table>
          <tbody>
            <EntryRow {...defaults} {...props} />
          </tbody>
        </table>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

test('renders resolved name, group HP, damage, and share', () => {
  renderRow()
  expect(screen.getByText('Goblin')).toBeInTheDocument()
  expect(screen.getByText('20')).toBeInTheDocument()
  expect(screen.getByText('10.0')).toBeInTheDocument()
  expect(screen.getByText('0.50')).toBeInTheDocument()
  expect(screen.getByLabelText('Share of HP budget for Goblin')).toHaveValue(50)
})

test('editing the share percent recomputes HP each and autosaves it', async () => {
  let saved: Record<string, unknown> | null = null
  server.use(
    http.put(`${BASE}/monster-factory/encounters/:id/entries/:entryId`, async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ entry: makeEntry(), tally: null })
    }),
  )
  renderRow()
  const shareInput = screen.getByLabelText('Share of HP budget for Goblin')
  fireEvent.change(shareInput, { target: { value: '25' } })

  // 25% of 40 HP budget / count(2) = 5 each
  await waitFor(() => expect(screen.getByLabelText('HP each for Goblin')).toHaveValue(5))
  await waitFor(() => expect(saved).toEqual({ hp_each: 5 }), { timeout: 2000 })
})

test('toggling lock saves immediately', async () => {
  let saved: Record<string, unknown> | null = null
  server.use(
    http.put(`${BASE}/monster-factory/encounters/:id/entries/:entryId`, async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ entry: makeEntry({ hp_locked: true }), tally: null })
    }),
  )
  renderRow()
  fireEvent.click(screen.getByLabelText('Lock Goblin'))
  await waitFor(() => expect(saved).toEqual({ hp_locked: true }))
})

test('duplicate as new monster calls the fork endpoint', async () => {
  let forked = false
  server.use(
    http.post(`${BASE}/monster-factory/encounters/:id/entries/:entryId/fork`, () => {
      forked = true
      return HttpResponse.json({ entry: makeEntry({ monster_stat_block: makeMonster({ id: 'm-2' }) }), tally: null })
    }),
  )
  renderRow()
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate as new monster' }))
  await waitFor(() => expect(forked).toBe(true))
})

test('removing an entry calls delete', async () => {
  let deleted = false
  server.use(
    http.delete(`${BASE}/monster-factory/encounters/:id/entries/:entryId`, () => {
      deleted = true
      return HttpResponse.json({ entry: null, tally: null })
    }),
  )
  renderRow()
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
  await waitFor(() => expect(deleted).toBe(true))
})

test('shows the AC and attack bonus hit-chance cells and lets AC be edited', async () => {
  let saved: Record<string, unknown> | null = null
  server.use(
    http.get(`${BASE}/api/v1/rule-systems/:id/hit-chance`, ({ request }) => {
      const url = new URL(request.url)
      const defense = Number(url.searchParams.get('defense'))
      return HttpResponse.json({ hit_chance: defense === 13 ? 0.55 : 0.6 })
    }),
    http.put(`${BASE}/monster-factory/encounters/:id/entries/:entryId`, async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ entry: makeEntry(), tally: null })
    }),
  )
  renderRow({ ruleSystemId: 1 })

  await waitFor(() => {
    expect(screen.getByText(/Party hits about 55% \(target 55%\)/)).toBeInTheDocument()
  })
  expect(screen.getByText(/Hits average party AC about 60% \(target 60%\)/)).toBeInTheDocument()

  fireEvent.change(screen.getByLabelText('AC for Goblin'), { target: { value: '16' } })
  await waitFor(() => expect(saved).toEqual({ ac_override: 16 }), { timeout: 2000 })
})

test('clicking Suggest bonus fills attack_bonus_override and autosaves it', async () => {
  let saved: Record<string, unknown> | null = null
  server.use(
    http.get(`${BASE}/api/v1/rule-systems/:id/hit-chance`, () => HttpResponse.json({ hit_chance: 0.6 })),
    http.get(`${BASE}/api/v1/rule-systems/:id/suggest-attack-bonus`, () => HttpResponse.json({ attack_bonus: 8 })),
    http.put(`${BASE}/monster-factory/encounters/:id/entries/:entryId`, async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ entry: makeEntry(), tally: null })
    }),
  )
  renderRow({ ruleSystemId: 1 })
  await waitFor(() => screen.getByRole('button', { name: 'Suggest bonus' }))
  fireEvent.click(screen.getByRole('button', { name: 'Suggest bonus' }))

  await waitFor(() => expect(screen.getByLabelText('Attack bonus for Goblin')).toHaveValue(8))
  await waitFor(() => expect(saved).toEqual({ attack_bonus_override: 8 }), { timeout: 2000 })
})

test('shows the edit-library notice only for saved-template monsters', () => {
  renderRow({ entry: makeEntry({ monster_stat_block: makeMonster({ is_saved_template: true }) }) })
  expect(screen.getByText(/This edits the library monster/)).toBeInTheDocument()
})

test('does not show the notice for combat-local monsters', () => {
  renderRow({ entry: makeEntry({ monster_stat_block: makeMonster({ is_saved_template: false }) }) })
  expect(screen.queryByText(/This edits the library monster/)).not.toBeInTheDocument()
})
