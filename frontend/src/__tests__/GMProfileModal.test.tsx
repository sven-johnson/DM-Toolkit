import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { GMProfileModal } from '../components/MonsterFactory/GMProfileModal'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { GMProfile } from '../types/monsterFactory'

function makeProfile(overrides: Partial<GMProfile> = {}): GMProfile {
  return {
    id: 'gm-1', name: 'Default', is_default: true, created_at: '2024-01-01', updated_at: '2024-01-01',
    lethality: {
      threat_turns_trivial: 6.0, threat_turns_easy: 5.0, threat_turns_medium: 3.5,
      threat_turns_hard: 2.25, threat_turns_deadly: 1.5, damage_smoothing: 0.85, hp_smoothing: 1.10,
      one_shot_prevention_threshold: 0.60, boss_nova_multiplier: 1.5, allow_player_death: false,
    },
    combat_duration: {
      target_rounds_trivial: 1.5, target_rounds_easy: 2.5, target_rounds_medium: 3.5,
      target_rounds_hard: 5.0, target_rounds_deadly: 6.0, round_variance_tolerance: 1.0,
    },
    action_economy: {
      multiplier_trivial: 0.6, multiplier_easy: 0.8, multiplier_medium: 1.0,
      multiplier_hard: 1.2, multiplier_deadly: 1.4,
      bonus_action_estimate: 0.5, legendary_action_override: null, lair_actions_enabled: true,
    },
    hit_rate: {
      monster_hit_rate_trivial: 0.40, monster_hit_rate_easy: 0.50, monster_hit_rate_medium: 0.60,
      monster_hit_rate_hard: 0.65, monster_hit_rate_deadly: 0.70,
      player_hit_rate_trivial: 0.75, player_hit_rate_easy: 0.65, player_hit_rate_medium: 0.55,
      player_hit_rate_hard: 0.50, player_hit_rate_deadly: 0.45,
    },
    saving_throw: { save_dc_base: 8, save_dc_proficiency_scaling: true, save_dc_difficulty_bonus: 1 },
    minion: { minion_one_hit_kill: false, minion_hp_fraction: 0.25, minion_damage_fraction: 0.40 },
    warnings: {
      warn_nova_threshold: true, warn_one_shot_risk: true, warn_action_economy_imbalance: true,
      warn_round_duration_deviation: true, show_math: false, budget_tolerance_pct: 10,
    },
    ...overrides,
  }
}

function renderModal() {
  server.use(
    http.get(`${BASE}/monster-factory/profiles`, () => HttpResponse.json([makeProfile()])),
    http.get(`${BASE}/monster-factory/profiles/presets`, () => HttpResponse.json([])),
    http.get(`${BASE}/monster-factory/profiles/:id/presets`, () => HttpResponse.json([])),
  )
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <GMProfileModal isOpen onClose={() => {}} onProfileChange={() => {}} />
    </QueryClientProvider>,
  )
}

async function openEditor() {
  await waitFor(() => screen.getByTitle('Edit'))
  fireEvent.click(screen.getByTitle('Edit'))
  await waitFor(() => screen.getByLabelText('Profile Name'))
}

test('budget tolerance % is editable and saved under warnings', async () => {
  let saved: Record<string, unknown> | null = null
  renderModal()
  await openEditor()
  server.use(
    http.put(`${BASE}/monster-factory/profiles/:id`, async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(makeProfile())
    }),
  )

  const toleranceInput = document.querySelector('input[name="budget_tolerance_pct"]') as HTMLInputElement
  expect(toleranceInput).toHaveValue(10)
  fireEvent.change(toleranceInput, { target: { value: '15' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }))

  await waitFor(() => expect(saved).not.toBeNull())
  expect((saved!.warnings as Record<string, unknown>).budget_tolerance_pct).toBe(15)
})

test('legacy fields are grouped under a collapsed Legacy Settings section', async () => {
  renderModal()
  await openEditor()

  expect(screen.getByText('Legacy Settings (no longer used)')).toBeInTheDocument()
  expect(screen.queryByText('Hit Rates')).not.toBeInTheDocument()
  // One-shot prevention stays visible in Lethality Settings, not moved to Legacy.
  expect(screen.getByText('One-Shot Prevention')).toBeInTheDocument()
})

test('Combat Presets section is shown when editing an existing profile', async () => {
  renderModal()
  await openEditor()
  expect(screen.getByText('Combat Presets')).toBeInTheDocument()
})

test('Combat Presets section is not shown for a brand-new profile', async () => {
  renderModal()
  await waitFor(() => screen.getByText('+ New Profile'))
  fireEvent.click(screen.getByText('+ New Profile'))
  await waitFor(() => screen.getByLabelText('Profile Name'))
  expect(screen.queryByText('Combat Presets')).not.toBeInTheDocument()
})
