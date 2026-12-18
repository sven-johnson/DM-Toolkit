import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { BudgetPanel } from '../components/PlannedCombat/BudgetPanel'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { CombatDifficultyPreset, SavedEncounter } from '../types/plannedCombat'

const PRESETS: CombatDifficultyPreset[] = [
  {
    id: 'preset-easy', gm_profile_id: 'gm-1', name: 'Easy', sort_order: 0,
    nova_rounds: 1.0, sustained_rounds: 1.0, tpk_rounds: 8.0,
    target_player_hit_pct: 65, target_monster_hit_pct: 50,
    created_at: '2024-01-01', updated_at: '2024-01-01',
  },
  {
    id: 'preset-medium', gm_profile_id: 'gm-1', name: 'Medium', sort_order: 1,
    nova_rounds: 1.0, sustained_rounds: 2.0, tpk_rounds: 6.0,
    target_player_hit_pct: 55, target_monster_hit_pct: 60,
    created_at: '2024-01-01', updated_at: '2024-01-01',
  },
]

function makeEncounter(overrides: Partial<SavedEncounter> = {}): SavedEncounter {
  return {
    id: 'enc-1', name: 'Test Combat', gm_profile_id: 'gm-1', difficulty: 'medium',
    party_size: 4, party_avg_level: 5, party_avg_hp: 35, party_total_hp: 140,
    party_lowest_hp: 28, party_avg_ac: 15, party_nova_damage: 60, party_sustained_damage: 24,
    party_avg_attack_bonus: 6, expected_rounds: 4, expected_rounds_min: 3, expected_rounds_max: 5,
    preset_id: 'preset-medium', campaign_id: 'camp-1', nova_rounds: '1.0', sustained_rounds: '2.0',
    tpk_rounds: '6.0', target_player_hit_pct: 55, target_monster_hit_pct: 60, baseline_ac: null,
    balance_mode: 'white_box', model_adjustments: null, notes: null, status: 'draft',
    created_at: '2024-01-01', updated_at: '2024-01-01', encounter_monsters: [], total_monster_count: 0,
    resolved_entries: {}, tally: null,
    ...overrides,
  }
}

function renderPanel(encounter: SavedEncounter) {
  server.use(http.get(`${BASE}/monster-factory/profiles/:id/presets`, () => HttpResponse.json(PRESETS)))
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <BudgetPanel encounter={encounter} gmProfileId="gm-1" />
    </QueryClientProvider>,
  )
}

test('shows the derived HP and damage budgets with formulas', async () => {
  renderPanel(makeEncounter())
  // hp_budget = 1.0*60 + 2.0*24 = 108.0 ; damage_budget_per_round = 140/6 = 23.3
  await waitFor(() => expect(screen.getByText('108.0')).toBeInTheDocument())
  expect(screen.getByText('23.3')).toBeInTheDocument()
  expect(screen.getByText(/nova rounds × party nova/)).toBeInTheDocument()
})

test('selecting a different preset applies it', async () => {
  let applied: Record<string, unknown> | null = null
  server.use(
    http.post(`${BASE}/monster-factory/encounters/:id/apply-preset`, async ({ request }) => {
      applied = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(makeEncounter({ preset_id: 'preset-easy', nova_rounds: '1.0', sustained_rounds: '1.0', tpk_rounds: '8.0', target_player_hit_pct: 65, target_monster_hit_pct: 50 }))
    }),
  )
  renderPanel(makeEncounter())
  await waitFor(() => screen.getByRole('option', { name: 'Easy' }))
  fireEvent.change(screen.getByLabelText('Preset'), { target: { value: 'preset-easy' } })
  await waitFor(() => expect(applied).toEqual({ preset_id: 'preset-easy' }))
})

test('shows "(edited)" when a field differs from the selected preset', async () => {
  renderPanel(makeEncounter())
  await waitFor(() => screen.getByLabelText('Nova rounds'))
  expect(screen.queryByText('(edited)')).not.toBeInTheDocument()

  fireEvent.change(screen.getByLabelText('Nova rounds'), { target: { value: '3' } })
  await waitFor(() => {
    expect(screen.getByText('(edited)', { exact: false })).toBeInTheDocument()
  })
})

test('debounced autosave sends only the changed field', async () => {
  let saved: Record<string, unknown> | null = null
  server.use(
    http.put(`${BASE}/monster-factory/encounters/:id`, async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(makeEncounter({ tpk_rounds: '4.0' }))
    }),
  )
  renderPanel(makeEncounter())
  await waitFor(() => screen.getByLabelText('TPK rounds'))
  fireEvent.change(screen.getByLabelText('TPK rounds'), { target: { value: '4' } })

  await waitFor(() => expect(saved).not.toBeNull(), { timeout: 2000 })
  expect(saved).toEqual({ tpk_rounds: 4 })
})
