import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { DistributeRemainderControl } from '../components/PlannedCombat/DistributeRemainderControl'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { SavedEncounter } from '../types/plannedCombat'

function makeEncounter(overrides: Partial<SavedEncounter> = {}): SavedEncounter {
  return {
    id: 'enc-1', name: 'Test', gm_profile_id: null, difficulty: 'medium',
    party_size: 4, party_avg_level: 5, party_avg_hp: 35, party_total_hp: 140,
    party_lowest_hp: 28, party_avg_ac: 15, party_nova_damage: 60, party_sustained_damage: 24,
    party_avg_attack_bonus: 6, expected_rounds: 4, expected_rounds_min: 3, expected_rounds_max: 5,
    preset_id: null, campaign_id: 'camp-1', nova_rounds: '1.0', sustained_rounds: '2.0',
    tpk_rounds: '6.0', target_player_hit_pct: 55, target_monster_hit_pct: 60, baseline_ac: null,
    balance_mode: 'white_box', model_adjustments: null, notes: null, status: 'draft',
    created_at: '2024-01-01', updated_at: '2024-01-01', encounter_monsters: [], total_monster_count: 0,
    resolved_entries: {}, tally: null,
    ...overrides,
  }
}

function renderControl() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <DistributeRemainderControl encounterId="enc-1" hpBudget={108} />
    </QueryClientProvider>,
  )
}

test('applying shows the residual computed from the response', async () => {
  let sentMode: string | null = null
  server.use(
    http.post(`${BASE}/monster-factory/encounters/:id/distribute-remainder`, async ({ request }) => {
      sentMode = ((await request.json()) as { mode: string }).mode
      return HttpResponse.json(makeEncounter())
    }),
  )
  renderControl()
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

  await waitFor(() => expect(sentMode).toBe('proportional'))
  // Blank encounter has no entries, so allocated HP is 0; residual = 108 - 0.
  await waitFor(() => {
    expect(screen.getByText(/Residual after applying: 108.0 HP/)).toBeInTheDocument()
  })
})

test('switching mode sends the selected mode', async () => {
  let sentMode: string | null = null
  server.use(
    http.post(`${BASE}/monster-factory/encounters/:id/distribute-remainder`, async ({ request }) => {
      sentMode = ((await request.json()) as { mode: string }).mode
      return HttpResponse.json(makeEncounter())
    }),
  )
  renderControl()
  fireEvent.change(screen.getByLabelText('Distribute remainder'), { target: { value: 'equal' } })
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }))

  await waitFor(() => expect(sentMode).toBe('equal'))
})
