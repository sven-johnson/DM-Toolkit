import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { EncounterTemplatesPage } from '../pages/EncounterTemplatesPage'
import { server } from '../test/server'
import { BASE } from '../test/handlers'

const ROLE = {
  id: 'role-1', name: 'Brute', description: null, action_weight: 1.0, hp_share_tier: 'medium',
  ac_profile: 'medium', damage_profile: 'medium', is_boss_eligible: false, is_minion: false,
  default_attack_count: 1, preferred_conditions: null, created_at: '2024-01-01', updated_at: '2024-01-01',
}

function seededTemplate() {
  return {
    id: 't-seeded', name: 'Horde', description: 'An overwhelming swarm.', is_custom: false,
    created_at: '2024-01-01', updated_at: '2024-01-01',
    slots: [{
      id: 's-1', encounter_template_id: 't-seeded', combat_role_archetype_id: 'role-1', combat_role: ROLE,
      default_count: 8, is_required: true, sort_order: 0, label: null,
      hp_share_pct: null, damage_share_pct: null, attacks_per_round: null,
    }],
  }
}

function customTemplate() {
  return {
    id: 't-custom', name: 'My Template', description: null, is_custom: true,
    created_at: '2024-01-01', updated_at: '2024-01-01',
    slots: [
      {
        id: 's-2', encounter_template_id: 't-custom', combat_role_archetype_id: 'role-1', combat_role: ROLE,
        default_count: 1, is_required: false, sort_order: 0, label: 'Boss',
        hp_share_pct: 75, damage_share_pct: 75, attacks_per_round: 2,
      },
      {
        id: 's-3', encounter_template_id: 't-custom', combat_role_archetype_id: 'role-1', combat_role: ROLE,
        default_count: 1, is_required: false, sort_order: 1, label: 'Minion',
        hp_share_pct: 15, damage_share_pct: 15, attacks_per_round: 1,
      },
    ],
  }
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <EncounterTemplatesPage />
    </QueryClientProvider>,
  )
}

function mockTemplates(templates: Record<string, unknown>[]) {
  server.use(http.get(`${BASE}/monster-factory/encounter-templates`, () => HttpResponse.json(templates)))
}

test('seeded templates show a badge and no edit/delete actions', async () => {
  mockTemplates([seededTemplate()])
  renderPage()
  await waitFor(() => screen.getByText('Horde'))
  expect(screen.getByText('Seeded')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  expect(screen.getByText(/8× Brute/)).toBeInTheDocument()
})

test('custom templates show composition shares and can be expanded for editing', async () => {
  mockTemplates([customTemplate()])
  renderPage()
  await waitFor(() => screen.getByText('My Template'))
  expect(screen.getByText(/1× Boss — 75% HP \/ 75% dmg/)).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.getByText(/HP share total: 90%/)).toBeInTheDocument()
  expect(screen.getAllByText(/does not total 100%/).length).toBeGreaterThan(0)
})

test('editing a slot field autosaves', async () => {
  let saved: Record<string, unknown> | null = null
  mockTemplates([customTemplate()])
  server.use(
    http.put(`${BASE}/monster-factory/encounter-templates/:id/slots/:slotId`, async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(customTemplate().slots[0])
    }),
  )
  renderPage()
  await waitFor(() => screen.getByText('My Template'))
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))

  fireEvent.change(screen.getByLabelText('HP share for Boss slot'), { target: { value: '80' } })
  await waitFor(() => expect(saved).toEqual({ hp_share_pct: 80 }), { timeout: 2000 })
})

test('delete asks for confirmation before deleting', async () => {
  let deleted = false
  mockTemplates([customTemplate()])
  server.use(
    http.delete(`${BASE}/monster-factory/encounter-templates/:id`, () => {
      deleted = true
      return new HttpResponse(null, { status: 204 })
    }),
  )
  renderPage()
  await waitFor(() => screen.getByText('My Template'))

  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(screen.getByText('Delete "My Template"?')).toBeInTheDocument()
  expect(deleted).toBe(false)

  fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
  await waitFor(() => expect(deleted).toBe(true))
})
