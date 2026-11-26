import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { vi } from 'vitest'
import {
  CHARACTER_TURN_EDITOR_CONFIG,
  MONSTER_TURN_EDITOR_CONFIG,
  TurnEditor,
  type TurnEditorProps,
} from '../components/Characters/TurnEditor'
import type { CharacterTurnSummary, ConvertManualResult } from '../types'
import type { DamageSource } from '../types/monsterLibrary'
import { server } from '../test/server'
import { BASE } from '../test/handlers'

// TurnEditor is purely presentational (Combat Planner rework Task 4.3) -- all
// data and mutations come in as props, so these tests exercise it directly
// with mocked callbacks instead of a real backend. The one exception is the
// "edit source" modal it opens internally, which does call a couple of hooks
// (useDefaultGMProfile / useNameSuggestions); those endpoints are mocked
// per-test via MSW where exercised.

const DAGGER: DamageSource = {
  id: 1, character_id: 'char-1', monster_stat_block_id: null, name: 'Dagger', kind: 'weapon',
  usage_type: 'at_will', damage_dice_count: 1, damage_die_size: 4, flat_modifier: 3,
  average_override: null, damage_type: null, range_text: null, attack_bonus: null,
  save_dc: null, save_ability: null, notes: null, sort_order: 0,
  average_damage: 5.5, dice_notation: '1d4+3', created_at: '2024-01-01', updated_at: '2024-01-01',
}

const SHORTSWORD: DamageSource = {
  ...DAGGER, id: 2, name: 'Shortsword', damage_die_size: 6, average_damage: 6.5, dice_notation: '1d6+3',
}

function makeTurn(overrides: Partial<CharacterTurnSummary> = {}): CharacterTurnSummary {
  return {
    id: 100,
    name: 'Nova',
    turn_type: 'nova',
    is_primary: true,
    notes: null,
    sort_order: 0,
    line_items: [
      {
        id: 10, damage_source_id: 1, name: 'Dagger', dice_notation: '1d4+3',
        average_damage: 5.5, quantity: 2, is_bonus_action: false, notes: null, sort_order: 0,
      },
    ],
    turn_total: 11.0,
    breakdown_text: '2 x Dagger (5.5) = 11.0',
    ...overrides,
  }
}

function makeProps(overrides: Partial<TurnEditorProps> = {}): TurnEditorProps {
  return {
    config: CHARACTER_TURN_EDITOR_CONFIG,
    turns: [makeTurn()],
    isLoading: false,
    damageSources: [DAGGER, SHORTSWORD],
    onCreateTurn: vi.fn().mockResolvedValue(makeTurn()),
    onUpdateTurn: vi.fn().mockResolvedValue(makeTurn()),
    onDeleteTurn: vi.fn().mockResolvedValue(undefined),
    onReorderTurns: vi.fn().mockResolvedValue(undefined),
    onCreateLineItem: vi.fn().mockResolvedValue(makeTurn().line_items[0]),
    onUpdateLineItem: vi.fn().mockResolvedValue(makeTurn().line_items[0]),
    onDeleteLineItem: vi.fn().mockResolvedValue(undefined),
    onReorderLineItems: vi.fn().mockResolvedValue(undefined),
    onConvertManual: vi.fn().mockResolvedValue({ converted: [], skipped: [], created_sources: [] } as ConvertManualResult),
    onSaveSource: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

function renderEditor(overrides: Partial<TurnEditorProps> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const props = makeProps(overrides)
  render(
    <QueryClientProvider client={qc}>
      <TurnEditor {...props} />
    </QueryClientProvider>,
  )
  return props
}

test('renders breakdown_text and total in the turn footer', () => {
  renderEditor()
  const footer = document.querySelector('.te-turn-footer') as HTMLElement
  expect(within(footer).getByText(/2 x Dagger \(5\.5\) = 11\.0/)).toBeInTheDocument()
  expect(within(footer).getByText('11.0')).toBeInTheDocument()
})

test('summary panel shows the primary nova turn total under its label', () => {
  renderEditor()
  expect(screen.getByText('Nova Damage')).toBeInTheDocument()
  const stat = screen.getByText('Nova Damage').closest('.te-summary-stat')
  expect(within(stat as HTMLElement).getByText('11.0')).toBeInTheDocument()
})

test('picking a damage source not already on the turn creates a new line item', async () => {
  const user = userEvent.setup()
  const props = renderEditor()

  await user.click(screen.getByRole('button', { name: '+ Add damage source' }))
  const popover = document.querySelector('.dsk-popover') as HTMLElement
  await user.click(within(popover).getByText('Shortsword'))

  expect(props.onCreateLineItem).toHaveBeenCalledWith(100, expect.objectContaining({
    damage_source_id: 2, quantity: 1,
  }))
  expect(props.onUpdateLineItem).not.toHaveBeenCalled()
})

test('picking a damage source already on the turn increments its quantity instead of adding a row', async () => {
  const user = userEvent.setup()
  const props = renderEditor()

  await user.click(screen.getByRole('button', { name: '+ Add damage source' }))
  const popover = document.querySelector('.dsk-popover') as HTMLElement
  await user.click(within(popover).getByText('Dagger'))

  expect(props.onUpdateLineItem).toHaveBeenCalledWith(100, 10, expect.objectContaining({
    damage_source_id: 1, quantity: 3,
  }))
  expect(props.onCreateLineItem).not.toHaveBeenCalled()
})

test('quantity stepper "+" increments via onUpdateLineItem', async () => {
  const user = userEvent.setup()
  const props = renderEditor()

  await user.click(screen.getByRole('button', { name: 'Increase quantity' }))
  expect(props.onUpdateLineItem).toHaveBeenCalledWith(100, 10, expect.objectContaining({ quantity: 3 }))
})

test('quantity stepper "-" decrements via onUpdateLineItem', async () => {
  const user = userEvent.setup()
  const props = renderEditor()

  await user.click(screen.getByRole('button', { name: 'Decrease quantity' }))
  expect(props.onUpdateLineItem).toHaveBeenCalledWith(100, 10, expect.objectContaining({ quantity: 1 }))
})

test('add custom entry creates a manual line item', async () => {
  const user = userEvent.setup()
  const props = renderEditor()

  await user.click(screen.getByRole('button', { name: '+ Add custom entry' }))

  expect(props.onCreateLineItem).toHaveBeenCalledWith(100, expect.objectContaining({
    name: 'New item', average_damage: 0,
  }))
})

test('source-backed row shows read-only average and a link to edit the source', () => {
  renderEditor()
  expect(screen.getByRole('button', { name: 'Dagger' })).toBeInTheDocument()
  expect(screen.getByText('5.5')).toBeInTheDocument()
})

test('convert manual entries calls the callback and shows a result summary', async () => {
  const user = userEvent.setup()
  const props = renderEditor({
    onConvertManual: vi.fn().mockResolvedValue({
      converted: [11, 12], skipped: [13], created_sources: ['Claw'],
    } satisfies ConvertManualResult),
  })

  await user.click(screen.getByRole('button', { name: 'Convert manual entries' }))

  expect(props.onConvertManual).toHaveBeenCalled()
  await waitFor(() => {
    expect(screen.getByText(/Converted 2 entries into 1 new source, skipped 1\./)).toBeInTheDocument()
  })
})

test('convert manual entries reports when there is nothing to convert', async () => {
  const user = userEvent.setup()
  renderEditor({
    onConvertManual: vi.fn().mockResolvedValue({ converted: [], skipped: [], created_sources: [] } satisfies ConvertManualResult),
  })

  await user.click(screen.getByRole('button', { name: 'Convert manual entries' }))
  await waitFor(() => {
    expect(screen.getByText(/Nothing to convert\./)).toBeInTheDocument()
  })
})

test('clicking a source-backed row name opens the edit-source modal', async () => {
  server.use(
    http.get(`${BASE}/monster-factory/profiles`, () => HttpResponse.json([])),
    http.get(`${BASE}/monster-factory/name-suggestions`, () => HttpResponse.json([])),
  )
  const user = userEvent.setup()
  renderEditor()

  await user.click(screen.getByRole('button', { name: 'Dagger' }))
  expect(await screen.findByText('Edit Damage Source')).toBeInTheDocument()
})

// ── Monster-mode config (Task 4.4 will wire a real page; this proves the
// shared component itself behaves correctly for the monster owner type) ──────

test('monster config uses standard/variant turn types and a "Damage Per Round" summary label', async () => {
  const user = userEvent.setup()
  renderEditor({
    config: MONSTER_TURN_EDITOR_CONFIG,
    turns: [makeTurn({ turn_type: 'standard' })],
  })

  expect(screen.getByText('Damage Per Round')).toBeInTheDocument()
  expect(screen.queryByText('Nova Damage')).not.toBeInTheDocument()
  expect(screen.getByText('Standard')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: '+ Add Turn' }))
  const typeSelect = screen.getByRole('combobox') as HTMLSelectElement
  const optionLabels = Array.from(typeSelect.options).map((o) => o.textContent)
  expect(optionLabels).toEqual(['Standard', 'Variant'])
})

test('isLoading shows a loading message instead of the turn list', () => {
  renderEditor({ isLoading: true })
  expect(screen.getByText('Loading turns…')).toBeInTheDocument()
  expect(screen.queryByText('Nova Damage')).not.toBeInTheDocument()
})

test('empty state shows the config-provided copy', () => {
  renderEditor({ turns: [] })
  expect(screen.getByText('No damage turns set up yet.')).toBeInTheDocument()
})
