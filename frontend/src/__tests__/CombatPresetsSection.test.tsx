import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { CombatPresetsSection } from '../components/MonsterFactory/CombatPresetsSection'
import { server } from '../test/server'
import { BASE } from '../test/handlers'
import type { CombatDifficultyPreset } from '../types/plannedCombat'

function makePreset(overrides: Partial<CombatDifficultyPreset> = {}): CombatDifficultyPreset {
  return {
    id: 'preset-1', gm_profile_id: 'gm-1', name: 'Medium', sort_order: 1,
    nova_rounds: 1.0, sustained_rounds: 2.0, tpk_rounds: 6.0,
    target_player_hit_pct: 55, target_monster_hit_pct: 60,
    created_at: '2024-01-01', updated_at: '2024-01-01',
    ...overrides,
  }
}

function renderSection() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <CombatPresetsSection profileId="gm-1" />
    </QueryClientProvider>,
  )
}

function mockPresets(presets: CombatDifficultyPreset[]) {
  server.use(http.get(`${BASE}/monster-factory/profiles/:id/presets`, () => HttpResponse.json(presets)))
}

test('seeded preset values pass native HTML5 constraint validation', async () => {
  // Regression test: min/step combinations that don't share a common grid
  // (e.g. min=0.1 with step=0.5) make the browser silently block submission
  // of ANY <form> these inputs live inside -- including the outer GM Profile
  // form, which shares no react-hook-form registration with these plain
  // inputs and so showed no validation error anywhere. Only caught by a live
  // e2e run; this check would have caught it without one.
  mockPresets([
    makePreset({ id: 'p-easy', name: 'Easy', nova_rounds: 1.0, sustained_rounds: 1.0, tpk_rounds: 8.0 }),
    makePreset({ id: 'p-medium', name: 'Medium', nova_rounds: 1.0, sustained_rounds: 2.0, tpk_rounds: 6.0 }),
    makePreset({ id: 'p-hard', name: 'Hard', nova_rounds: 2.0, sustained_rounds: 2.0, tpk_rounds: 4.5 }),
    makePreset({ id: 'p-lethal', name: 'Lethal', nova_rounds: 2.0, sustained_rounds: 3.0, tpk_rounds: 3.0 }),
  ])
  const { container } = renderSection()
  await waitFor(() => screen.getByLabelText('Nova rounds for Easy'))

  const numberInputs = container.querySelectorAll('input[type="number"]')
  const invalid = Array.from(numberInputs).filter((el) => !(el as HTMLInputElement).checkValidity())
  expect(invalid).toEqual([])
})

test('renders a row per preset with its fields', async () => {
  mockPresets([makePreset()])
  renderSection()
  await waitFor(() => expect(screen.getByLabelText('Preset name')).toHaveValue('Medium'))
  expect(screen.getByLabelText('Nova rounds for Medium')).toHaveValue(1)
  expect(screen.getByLabelText('TPK rounds for Medium')).toHaveValue(6)
})

test('editing a field autosaves the full preset payload', async () => {
  let saved: Record<string, unknown> | null = null
  mockPresets([makePreset()])
  server.use(
    http.put(`${BASE}/monster-factory/profiles/:id/presets/:presetId`, async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(makePreset({ tpk_rounds: 4.0 }))
    }),
  )
  renderSection()
  await waitFor(() => screen.getByLabelText('Preset name'))

  fireEvent.change(screen.getByLabelText('TPK rounds for Medium'), { target: { value: '4' } })
  await waitFor(() => expect(saved).toMatchObject({ tpk_rounds: 4 }), { timeout: 2000 })
})

test('Add Preset creates a new preset with sensible defaults', async () => {
  let created: Record<string, unknown> | null = null
  mockPresets([])
  server.use(
    http.post(`${BASE}/monster-factory/profiles/:id/presets`, async ({ request }) => {
      created = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(makePreset({ id: 'preset-2', name: 'New Preset' }), { status: 201 })
    }),
  )
  renderSection()
  await waitFor(() => screen.getByRole('button', { name: '+ Add Preset' }))
  fireEvent.click(screen.getByRole('button', { name: '+ Add Preset' }))

  await waitFor(() => expect(created).toMatchObject({ name: 'New Preset', nova_rounds: 1.0 }))
})

test('deleting a preset calls the delete endpoint', async () => {
  let deletedId: string | null = null
  mockPresets([makePreset()])
  server.use(
    http.delete(`${BASE}/monster-factory/profiles/:id/presets/:presetId`, ({ params }) => {
      deletedId = params.presetId as string
      return new HttpResponse(null, { status: 204 })
    }),
  )
  renderSection()
  await waitFor(() => screen.getByTitle('Delete preset'))
  fireEvent.click(screen.getByTitle('Delete preset'))

  await waitFor(() => expect(deletedId).toBe('preset-1'))
})
