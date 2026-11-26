import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QuickstartWizard } from '../components/PlannedCombat/QuickstartWizard'
import { CampaignProvider } from '../context/CampaignContext'
import { server } from '../test/server'
import { BASE } from '../test/handlers'

const TEMPLATE = {
  id: 'tmpl-1', name: 'Horde', description: 'A swarm.', is_custom: false,
  created_at: '2024-01-01', updated_at: '2024-01-01',
  slots: [{
    id: 'slot-1', encounter_template_id: 'tmpl-1', combat_role_archetype_id: 'role-1',
    combat_role: { id: 'role-1', name: 'Minion' }, default_count: 8, is_required: true, sort_order: 0,
    label: null, hp_share_pct: null, damage_share_pct: null, attacks_per_round: null,
  }],
}

const PRESET = {
  id: 'preset-1', gm_profile_id: 'gm-1', name: 'Medium', sort_order: 1,
  nova_rounds: 1.0, sustained_rounds: 2.0, tpk_rounds: 6.0,
  target_player_hit_pct: 55, target_monster_hit_pct: 60,
  created_at: '2024-01-01', updated_at: '2024-01-01',
}

const DRAFT = {
  template_name: 'Horde', hp_budget: 100, damage_budget_per_round: 20,
  achieved_total_hp: 96, achieved_total_damage_per_round: 19, hp_share_total_pct: 96, damage_share_total_pct: 95,
  slots: [{
    slot_id: 'slot-1', label: 'Minion', combat_role_name: 'Minion', count: 8, hp_each: 12,
    hp_share_pct: 96, damage_per_round_each: 2.4, damage_share_pct: 95,
    damage_source: { name: 'Strike', damage_dice_count: 1, damage_die_size: 4, flat_modifier: 0, dice_notation: '1d4', quantity: 1, per_attack_average: 2.4 },
    suggested_ac: 12, suggested_attack_bonus: 3,
  }],
  warnings: [],
}

function mockReferenceData() {
  server.use(
    http.get(`${BASE}/monster-factory/encounter-templates`, () => HttpResponse.json([TEMPLATE])),
    http.get(`${BASE}/monster-factory/profiles/:id/presets`, () => HttpResponse.json([PRESET])),
    http.get(`${BASE}/campaigns/:id/combat/party-summary`, () => HttpResponse.json({
      campaign_id: 'camp-1', rule_system_slug: 'dnd_5_5e', party_size: 4, avg_level: 5,
      avg_hp: 35, total_hp: 140, lowest_hp: 28, avg_ac: 15, party_nova: 60, party_sustained: 24,
      has_complete_data: true, incomplete_characters: [], characters: [],
    })),
    http.get(`${BASE}/monster-factory/name-suggestions`, () => HttpResponse.json([])),
  )
}

function renderWizard(onClose = () => {}) {
  mockReferenceData()
  sessionStorage.setItem('activeCampaignId', 'camp-1')
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <CampaignProvider>
        <MemoryRouter initialEntries={['/planned-combats']}>
          <Routes>
            <Route path="/planned-combats" element={<QuickstartWizard gmProfileId="gm-1" onClose={onClose} />} />
            <Route path="/planned-combats/:id" element={<div>Builder Page</div>} />
          </Routes>
        </MemoryRouter>
      </CampaignProvider>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  sessionStorage.clear()
})

test('steps through template, preset, party, names, and preview, then creates the combat', async () => {
  let quickstartBody: Record<string, unknown> | null = null
  let createBody: Record<string, unknown> | null = null
  server.use(
    http.post(`${BASE}/monster-factory/quickstart`, async ({ request }) => {
      quickstartBody = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(DRAFT)
    }),
    http.post(`${BASE}/monster-factory/encounters`, async ({ request }) => {
      createBody = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ id: 'enc-new' }, { status: 201 })
    }),
  )
  renderWizard()

  // Step 1: Template
  await waitFor(() => screen.getByText('Horde'))
  fireEvent.click(screen.getByText('Horde'))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))

  // Step 2: Preset
  await waitFor(() => screen.getByText('Medium'))
  fireEvent.click(screen.getByText('Medium'))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))

  // Step 3: Party (loaded from the campaign; leave untouched)
  await waitFor(() => expect(screen.getByLabelText('Total HP')).toHaveValue(140))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))

  await waitFor(() => expect(quickstartBody).not.toBeNull())
  expect(quickstartBody).toMatchObject({ template_id: 'tmpl-1', preset_id: 'preset-1', party_override: null })

  // Step 4: Names
  await waitFor(() => screen.getByDisplayValue('Minion'))
  fireEvent.change(screen.getByDisplayValue('Minion'), { target: { value: 'Goblin Scout' } })
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))

  // Step 5: Preview
  await waitFor(() => {
    expect(screen.getByText(/Budget 100 HP, draft allocates 96 HP/)).toBeInTheDocument()
  })
  fireEvent.click(screen.getByRole('button', { name: 'Create planned combat' }))

  await waitFor(() => expect(createBody).not.toBeNull())
  const draftSent = createBody!.draft as { slots: { label: string }[] }
  expect(draftSent.slots[0].label).toBe('Goblin Scout')

  await waitFor(() => expect(screen.getByText('Builder Page')).toBeInTheDocument())
})

test('editing the party in step 3 sends a party_override to quickstart and reapplies it after create', async () => {
  let quickstartBody: Record<string, unknown> | null = null
  let putBody: Record<string, unknown> | null = null
  server.use(
    http.post(`${BASE}/monster-factory/quickstart`, async ({ request }) => {
      quickstartBody = (await request.json()) as Record<string, unknown>
      return HttpResponse.json(DRAFT)
    }),
    http.post(`${BASE}/monster-factory/encounters`, () => HttpResponse.json({ id: 'enc-new' }, { status: 201 })),
    http.put(`${BASE}/monster-factory/encounters/:id`, async ({ request }) => {
      putBody = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({})
    }),
  )
  renderWizard()

  await waitFor(() => screen.getByText('Horde'))
  fireEvent.click(screen.getByText('Horde'))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  await waitFor(() => screen.getByText('Medium'))
  fireEvent.click(screen.getByText('Medium'))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))

  await waitFor(() => screen.getByLabelText('Total HP'))
  fireEvent.change(screen.getByLabelText('Total HP'), { target: { value: '200' } })
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))

  await waitFor(() => expect(quickstartBody).not.toBeNull())
  expect((quickstartBody!.party_override as { total_hp: number }).total_hp).toBe(200)

  await waitFor(() => screen.getByDisplayValue('Minion'))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  await waitFor(() => screen.getByText(/Budget 100 HP/))
  fireEvent.click(screen.getByRole('button', { name: 'Create planned combat' }))

  await waitFor(() => expect(putBody).not.toBeNull())
  expect(putBody).toMatchObject({ party_total_hp: 200 })
})

test('Close cancels the wizard without creating anything', async () => {
  const onClose = vi.fn()
  renderWizard(onClose)
  await waitFor(() => screen.getByText('Horde'))
  fireEvent.click(screen.getByLabelText('Close'))
  expect(onClose).toHaveBeenCalled()
})
