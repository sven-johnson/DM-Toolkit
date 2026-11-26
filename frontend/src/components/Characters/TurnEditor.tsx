import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useInlineEdit } from '../../hooks/useInlineEdit'
import type {
  CharacterTurnSummary,
  ConvertManualResult,
  CreateLineItemInput,
  CreateTurnInput,
  ReorderItemInput,
  TurnLineItemSummary,
  TurnType,
  UpdateLineItemInput,
  UpdateTurnInput,
} from '../../types'
import type { DamageSource, DamageSourceUpdate } from '../../types/monsterLibrary'
import { DamageSourceModal } from './DamageSourceModal'
import { DamageSourcePicker } from './DamageSourcePicker'
import './TurnEditor.css'

// ── Owner-type configuration ────────────────────────────────────────────────
//
// TurnEditor itself is purely presentational -- it takes data and callbacks
// as props instead of calling owner-specific hooks, so the same component
// serves both characters (nova/sustained/variant) and monsters
// (standard/variant). The owning page wires its own hooks and passes this
// config in (Combat Planner rework Task 4.3).

export interface TurnEditorConfig {
  ownerType: 'character' | 'monster'
  turnTypeOptions: { value: TurnType; label: string }[]
  /** Turn types that get a "Set Primary" affordance and a summary stat. */
  primaryTurnTypes: TurnType[]
  primaryLabels: Partial<Record<TurnType, string>>
  summaryHint: string
  emptyTitle: string
  emptySub: string
}

export const CHARACTER_TURN_EDITOR_CONFIG: TurnEditorConfig = {
  ownerType: 'character',
  turnTypeOptions: [
    { value: 'nova', label: 'Nova' },
    { value: 'sustained', label: 'Sustained' },
    { value: 'variant', label: 'Variant' },
  ],
  primaryTurnTypes: ['nova', 'sustained'],
  primaryLabels: { nova: 'Nova Damage', sustained: 'Sustained Damage' },
  summaryHint: 'Set one Nova and one Sustained turn as primary to auto-populate Monster Factory.',
  emptyTitle: 'No damage turns set up yet.',
  emptySub: 'Add a Nova turn for burst damage and a Sustained turn for regular combat rounds.',
}

export const MONSTER_TURN_EDITOR_CONFIG: TurnEditorConfig = {
  ownerType: 'monster',
  turnTypeOptions: [
    { value: 'standard', label: 'Standard' },
    { value: 'variant', label: 'Variant' },
  ],
  primaryTurnTypes: ['standard'],
  primaryLabels: { standard: 'Damage Per Round' },
  summaryHint: 'Set one Standard turn as primary to feed this monster’s damage per round.',
  emptyTitle: 'No combat rounds set up yet.',
  emptySub: 'Add a Standard turn for this monster’s typical round of damage.',
}

export interface TurnEditorProps {
  config: TurnEditorConfig
  turns: CharacterTurnSummary[]
  isLoading: boolean
  damageSources: DamageSource[]
  onCreateTurn: (input: CreateTurnInput) => Promise<CharacterTurnSummary>
  onUpdateTurn: (turnId: number, input: UpdateTurnInput) => Promise<CharacterTurnSummary>
  onDeleteTurn: (turnId: number) => Promise<void>
  onReorderTurns: (items: ReorderItemInput[]) => Promise<unknown>
  onCreateLineItem: (turnId: number, input: CreateLineItemInput) => Promise<TurnLineItemSummary>
  onUpdateLineItem: (turnId: number, itemId: number, input: UpdateLineItemInput) => Promise<TurnLineItemSummary>
  onDeleteLineItem: (turnId: number, itemId: number) => Promise<void>
  onReorderLineItems: (turnId: number, items: ReorderItemInput[]) => Promise<unknown>
  onConvertManual: () => Promise<ConvertManualResult>
  onSaveSource: (sourceId: number, body: DamageSourceUpdate) => Promise<void>
}

// ── Badge ──────────────────────────────────────────────────────────────────────

function TypeBadge({ type, config }: { type: TurnType; config: TurnEditorConfig }) {
  const label = config.turnTypeOptions.find((o) => o.value === type)?.label ?? type
  return <span className={`te-badge te-badge--${type}`}>{label}</span>
}

// ── Line item row (handles its own autosave) ───────────────────────────────────

interface LineItemRowProps {
  item: TurnLineItemSummary
  turnId: number
  damageSources: DamageSource[]
  onUpdateLineItem: TurnEditorProps['onUpdateLineItem']
  onDeleteLineItem: TurnEditorProps['onDeleteLineItem']
  onEditSource: (source: DamageSource) => void
}

function SortableLineItemRow({
  item, turnId, damageSources, onUpdateLineItem, onDeleteLineItem, onEditSource,
}: LineItemRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  })
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  }

  const isSourceBacked = item.damage_source_id !== null
  const source = isSourceBacked ? damageSources.find((s) => s.id === item.damage_source_id) : undefined

  const [name, setName]       = useState(item.name)
  const [dice, setDice]       = useState(item.dice_notation ?? '')
  const [avg, setAvg]         = useState(String(item.average_damage))
  const [notes, setNotes]     = useState(item.notes ?? '')
  const [isBonus, setIsBonus] = useState(item.is_bonus_action)
  const [qty, setQty]         = useState(String(item.quantity))

  // Quantity can change out-of-band (the damage source picker increments an
  // existing row's quantity instead of adding a new one), so unlike the other
  // fields here, it needs to stay in sync with the prop rather than only
  // seeding from it once.
  useEffect(() => { setQty(String(item.quantity)) }, [item.quantity])

  function commit(patch: Partial<{
    name: string
    dice_notation: string | null
    average_damage: number
    quantity: number
    is_bonus_action: boolean
    notes: string | null
  }>) {
    void onUpdateLineItem(turnId, item.id, {
      damage_source_id: item.damage_source_id,
      quantity: patch.quantity ?? (parseInt(qty, 10) || 1),
      name: isSourceBacked ? undefined : (patch.name ?? name.trim()),
      dice_notation: isSourceBacked
        ? undefined
        : ('dice_notation' in patch ? patch.dice_notation ?? null : (dice || null)),
      average_damage: isSourceBacked
        ? undefined
        : ('average_damage' in patch ? patch.average_damage ?? 0 : (parseFloat(avg) || 0)),
      is_bonus_action: patch.is_bonus_action ?? isBonus,
      notes: 'notes' in patch ? patch.notes ?? null : (notes || null),
      sort_order: item.sort_order,
    })
  }

  function stepQuantity(delta: number) {
    const next = Math.max(1, (parseInt(qty, 10) || 1) + delta)
    setQty(String(next))
    commit({ quantity: next })
  }

  const subtotal = item.average_damage * item.quantity

  return (
    <div ref={setNodeRef} style={style} className="te-line-item-row">
      <span className="te-li-drag" {...listeners} {...attributes}>⋮⋮</span>

      {isSourceBacked ? (
        <button
          type="button"
          className="te-li-source-link"
          onClick={() => source && onEditSource(source)}
          title="Edit this damage source"
        >
          {item.name}
        </button>
      ) : (
        <input
          className="te-li-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => { if (name.trim() && name !== item.name) commit({ name: name.trim() }) }}
          placeholder="Name"
          aria-label="Line item name"
        />
      )}

      <div className="te-li-stepper">
        <button
          type="button"
          className="te-li-stepper-btn"
          onClick={() => stepQuantity(-1)}
          aria-label="Decrease quantity"
        >
          −
        </button>
        <input
          className="te-li-stepper-input"
          type="number"
          min={1}
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          onBlur={() => {
            const v = Math.max(1, parseInt(qty, 10) || 1)
            setQty(String(v))
            if (v !== item.quantity) commit({ quantity: v })
          }}
          aria-label="Quantity"
        />
        <button
          type="button"
          className="te-li-stepper-btn"
          onClick={() => stepQuantity(1)}
          aria-label="Increase quantity"
        >
          +
        </button>
      </div>

      {isSourceBacked ? (
        <span className="te-li-readonly te-li-mobile-hide">{item.dice_notation ?? '—'}</span>
      ) : (
        <input
          className="te-li-input te-li-mobile-hide"
          value={dice}
          onChange={(e) => setDice(e.target.value)}
          onBlur={() => { const v = dice || null; if (v !== item.dice_notation) commit({ dice_notation: v }) }}
          placeholder="e.g. 5d10"
          aria-label="Dice notation"
        />
      )}

      {isSourceBacked ? (
        <span className="te-li-readonly te-li-readonly--avg te-li-mobile-hide">{item.average_damage.toFixed(1)}</span>
      ) : (
        <input
          className="te-li-input te-li-mobile-hide"
          type="number"
          step="0.5"
          value={avg}
          onChange={(e) => setAvg(e.target.value)}
          onBlur={() => { const v = parseFloat(avg) || 0; if (v !== item.average_damage) commit({ average_damage: v }) }}
          aria-label="Average damage"
        />
      )}

      <span className="te-li-subtotal">{subtotal.toFixed(1)}</span>

      <input
        type="checkbox"
        className="te-li-checkbox te-li-mobile-hide"
        checked={isBonus}
        onChange={(e) => { setIsBonus(e.target.checked); commit({ is_bonus_action: e.target.checked }) }}
        aria-label="Bonus action"
      />

      <input
        className="te-li-input te-li-mobile-hide"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        onBlur={() => { const v = notes || null; if (v !== item.notes) commit({ notes: v }) }}
        placeholder="Context"
        aria-label="Notes"
      />

      <button
        type="button"
        className="te-li-del-btn"
        onClick={() => void onDeleteLineItem(turnId, item.id)}
        aria-label="Delete line item"
      >
        ✕
      </button>
    </div>
  )
}

// ── Turn card ────────────────────────────────────────────────────────────────

interface TurnCardProps {
  turn: CharacterTurnSummary
  config: TurnEditorConfig
  damageSources: DamageSource[]
  dragHandleListeners?: Record<string, unknown>
  dragHandleAttributes?: Record<string, unknown>
  onUpdateTurn: TurnEditorProps['onUpdateTurn']
  onDeleteTurn: (turn: CharacterTurnSummary) => void
  onSetPrimary: (turn: CharacterTurnSummary) => void
  onCreateLineItem: TurnEditorProps['onCreateLineItem']
  onUpdateLineItem: TurnEditorProps['onUpdateLineItem']
  onDeleteLineItem: TurnEditorProps['onDeleteLineItem']
  onReorderLineItems: TurnEditorProps['onReorderLineItems']
  onEditSource: (source: DamageSource) => void
}

function TurnCard({
  turn,
  config,
  damageSources,
  dragHandleListeners,
  dragHandleAttributes,
  onUpdateTurn,
  onDeleteTurn,
  onSetPrimary,
  onCreateLineItem,
  onUpdateLineItem,
  onDeleteLineItem,
  onReorderLineItems,
  onEditSource,
}: TurnCardProps) {
  const [expanded, setExpanded] = useState(true)
  const [notes, setNotes]       = useState(turn.notes ?? '')

  const { editing, draft, setDraft, startEdit, commit, cancel } = useInlineEdit(
    turn.name,
    (newName) => void onUpdateTurn(turn.id, {
      name: newName, turn_type: turn.turn_type, is_primary: turn.is_primary,
      notes: turn.notes, sort_order: turn.sort_order,
    }),
  )

  function handleNotesSave() {
    const v = notes || null
    if (v !== turn.notes) {
      void onUpdateTurn(turn.id, {
        name: turn.name, turn_type: turn.turn_type, is_primary: turn.is_primary,
        notes: v, sort_order: turn.sort_order,
      })
    }
  }

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  function handleItemDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const old = turn.line_items
    const oIdx = old.findIndex((li) => li.id === active.id)
    const nIdx = old.findIndex((li) => li.id === over.id)
    const reordered = arrayMove(old, oIdx, nIdx)
    void onReorderLineItems(turn.id, reordered.map((li, idx) => ({ id: li.id, sort_order: idx })))
  }

  function addManualLineItem() {
    void onCreateLineItem(turn.id, {
      name: 'New item',
      average_damage: 0,
      sort_order: turn.line_items.length,
    })
  }

  function pickDamageSource(source: DamageSource) {
    const existing = turn.line_items.find((li) => li.damage_source_id === source.id)
    if (existing) {
      void onUpdateLineItem(turn.id, existing.id, {
        damage_source_id: source.id,
        quantity: existing.quantity + 1,
        is_bonus_action: existing.is_bonus_action,
        notes: existing.notes,
        sort_order: existing.sort_order,
      })
    } else {
      void onCreateLineItem(turn.id, {
        damage_source_id: source.id,
        quantity: 1,
        sort_order: turn.line_items.length,
      })
    }
  }

  const borderClass = turn.is_primary ? `te-turn-card--primary-${turn.turn_type}` : ''
  const canBePrimary = config.primaryTurnTypes.includes(turn.turn_type)

  return (
    <div className={`te-turn-card ${borderClass}`}>
      {/* Header */}
      <div className="te-turn-header" onClick={() => setExpanded((p) => !p)}>
        <span
          className="te-drag-handle"
          {...dragHandleListeners}
          {...dragHandleAttributes}
          onClick={(e) => e.stopPropagation()}
        >
          ⋮⋮
        </span>

        {editing ? (
          <input
            className="te-turn-name-input"
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') cancel() }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <span
            className="te-turn-name te-turn-name-editable"
            onClick={(e) => { e.stopPropagation(); startEdit() }}
            title="Click to rename"
          >
            {turn.name}
          </span>
        )}

        <TypeBadge type={turn.turn_type} config={config} />
        {turn.is_primary && <span className="te-badge te-badge--primary">★ Primary</span>}

        {canBePrimary && !turn.is_primary && (
          <button
            type="button"
            className="te-header-btn te-header-btn--accent"
            onClick={(e) => { e.stopPropagation(); onSetPrimary(turn) }}
          >
            Set Primary
          </button>
        )}

        <button
          type="button"
          className="te-header-btn te-header-btn--danger"
          onClick={(e) => { e.stopPropagation(); onDeleteTurn(turn) }}
          aria-label="Delete turn"
        >
          🗑
        </button>

        <span className={`te-chevron${expanded ? ' te-chevron--open' : ''}`}>▶</span>
      </div>

      {/* Body */}
      {expanded && (
        <div className="te-turn-body" onClick={(e) => e.stopPropagation()}>
          {/* Notes */}
          <div className="te-notes-label">Notes</div>
          <textarea
            className="te-notes-input"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={handleNotesSave}
            placeholder="When does this turn apply?"
          />

          {/* Line items */}
          {turn.line_items.length > 0 && (
            <div className="te-line-items-header">
              <span />
              <span className="te-li-col-label">Name</span>
              <span className="te-li-col-label">Qty</span>
              <span className="te-li-col-label">Dice</span>
              <span className="te-li-col-label">Avg</span>
              <span className="te-li-col-label">Subtotal</span>
              <span className="te-li-col-label">BA</span>
              <span className="te-li-col-label">Notes</span>
              <span />
            </div>
          )}

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleItemDragEnd}>
            <SortableContext
              items={turn.line_items.map((li) => li.id)}
              strategy={verticalListSortingStrategy}
            >
              {turn.line_items.map((item) => (
                <SortableLineItemRow
                  key={item.id}
                  item={item}
                  turnId={turn.id}
                  damageSources={damageSources}
                  onUpdateLineItem={onUpdateLineItem}
                  onDeleteLineItem={onDeleteLineItem}
                  onEditSource={onEditSource}
                />
              ))}
            </SortableContext>
          </DndContext>

          <div className="te-add-row-actions">
            <DamageSourcePicker sources={damageSources} onPick={pickDamageSource} />
            <button type="button" className="te-add-li-btn" onClick={addManualLineItem}>
              + Add custom entry
            </button>
          </div>
        </div>
      )}

      {/* Footer */}
      {expanded && (
        <div className="te-turn-footer">
          {turn.line_items.length > 0 ? turn.breakdown_text : 'No entries yet.'}
          {' — '}
          Total: <strong>{turn.turn_total.toFixed(1)}</strong>
        </div>
      )}
    </div>
  )
}

// ── Sortable turn card wrapper ─────────────────────────────────────────────────

function SortableTurnCard(props: Omit<TurnCardProps, 'dragHandleListeners' | 'dragHandleAttributes'>) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.turn.id,
  })
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }

  return (
    <div ref={setNodeRef} style={style}>
      <TurnCard
        {...props}
        dragHandleListeners={listeners as Record<string, unknown>}
        dragHandleAttributes={attributes as unknown as Record<string, unknown>}
      />
    </div>
  )
}

// ── Add Turn form ──────────────────────────────────────────────────────────────

interface AddTurnFormProps {
  config: TurnEditorConfig
  onCreateTurn: TurnEditorProps['onCreateTurn']
  onDone: () => void
}

function AddTurnForm({ config, onCreateTurn, onDone }: AddTurnFormProps) {
  const { register, handleSubmit, formState: { isSubmitting } } = useForm<CreateTurnInput>({
    defaultValues: {
      name: '', turn_type: config.turnTypeOptions[0].value, is_primary: false, notes: null, sort_order: 0,
    },
  })

  async function onSubmit(values: CreateTurnInput) {
    await onCreateTurn({ ...values, notes: values.notes || null })
    onDone()
  }

  return (
    <div className="te-add-form">
      <div className="te-add-form-title">Add Turn</div>
      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)}>
        <div className="te-add-form-grid">
          <div className="te-add-form-field te-add-form-field--full">
            <label className="te-add-form-label">Name *</label>
            <input className="te-add-form-input" {...register('name', { required: true })}
              placeholder="e.g. Nova, Sustained — Spirit Active" />
          </div>
          <div className="te-add-form-field">
            <label className="te-add-form-label">Type</label>
            <select className="te-add-form-select" {...register('turn_type')}>
              {config.turnTypeOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <div className="te-add-form-field">
            <div className="te-add-form-check-row" style={{ paddingTop: '1.1rem' }}>
              <input type="checkbox" id="add-is-primary" {...register('is_primary')} />
              <label htmlFor="add-is-primary" className="te-add-form-check-label">Set as primary</label>
            </div>
          </div>
          <div className="te-add-form-field te-add-form-field--full">
            <label className="te-add-form-label">Notes (optional)</label>
            <input className="te-add-form-input" {...register('notes')} placeholder="When does this turn apply?" />
          </div>
        </div>
        <div className="te-add-form-actions" style={{ marginTop: '0.5rem' }}>
          <button type="button" className="te-form-cancel-btn" onClick={onDone}>Cancel</button>
          <button type="submit" className="te-form-save-btn" disabled={isSubmitting}>
            {isSubmitting ? 'Adding…' : 'Add Turn'}
          </button>
        </div>
      </form>
    </div>
  )
}

// ── Main TurnEditor ────────────────────────────────────────────────────────────

export function TurnEditor({
  config,
  turns,
  isLoading,
  damageSources,
  onCreateTurn,
  onUpdateTurn,
  onDeleteTurn,
  onReorderTurns,
  onCreateLineItem,
  onUpdateLineItem,
  onDeleteLineItem,
  onReorderLineItems,
  onConvertManual,
  onSaveSource,
}: TurnEditorProps) {
  const [showAddForm, setShowAddForm] = useState(false)
  const [editingSource, setEditingSource] = useState<DamageSource | null>(null)
  const [convertResult, setConvertResult] = useState<ConvertManualResult | null>(null)
  const [isConverting, setIsConverting] = useState(false)

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  const summaryStats = config.primaryTurnTypes.map((type) => ({
    type,
    label: config.primaryLabels[type] ?? type,
    turn: turns.find((t) => t.turn_type === type && t.is_primary),
  }))

  function handleTurnDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const oIdx = turns.findIndex((t) => t.id === active.id)
    const nIdx = turns.findIndex((t) => t.id === over.id)
    const reordered = arrayMove(turns, oIdx, nIdx)
    void onReorderTurns(reordered.map((t, idx) => ({ id: t.id, sort_order: idx })))
  }

  function handleDelete(turn: CharacterTurnSummary) {
    const label = config.turnTypeOptions.find((o) => o.value === turn.turn_type)?.label ?? turn.turn_type
    const msg = turn.is_primary
      ? `This is your primary ${label} turn. Deleting it will clear that value from Monster Factory calculations.\n\nDelete "${turn.name}"?`
      : `Delete "${turn.name}"?`
    if (!window.confirm(msg)) return
    void onDeleteTurn(turn.id)
  }

  function handleSetPrimary(turn: CharacterTurnSummary) {
    void onUpdateTurn(turn.id, {
      name: turn.name, turn_type: turn.turn_type, is_primary: true,
      notes: turn.notes, sort_order: turn.sort_order,
    })
  }

  async function handleConvertManual() {
    setIsConverting(true)
    try {
      const result = await onConvertManual()
      setConvertResult(result)
    } finally {
      setIsConverting(false)
    }
  }

  async function handleSaveSource(body: DamageSourceUpdate) {
    if (!editingSource) return
    await onSaveSource(editingSource.id, body)
    setEditingSource(null)
  }

  if (isLoading) return <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Loading turns…</p>

  return (
    <div className="te-root">
      {/* Summary panel */}
      <div className="te-summary">
        {summaryStats.map(({ type, label, turn }) => (
          <div className="te-summary-stat" key={type}>
            <strong>{label}</strong>
            <span>{turn ? turn.turn_total.toFixed(1) : '—'}</span>
          </div>
        ))}
        <div className="te-summary-hint">{config.summaryHint}</div>
      </div>

      {/* Convert manual entries */}
      <div className="te-convert-row">
        <button
          type="button"
          className="te-convert-btn"
          onClick={() => void handleConvertManual()}
          disabled={isConverting}
        >
          {isConverting ? 'Converting…' : 'Convert manual entries'}
        </button>
        {convertResult && (
          <span className="te-convert-result">
            {convertResult.converted.length === 0 && convertResult.skipped.length === 0
              ? 'Nothing to convert.'
              : `Converted ${convertResult.converted.length} entr${convertResult.converted.length === 1 ? 'y' : 'ies'}`
                + (convertResult.created_sources.length > 0
                  ? ` into ${convertResult.created_sources.length} new source${convertResult.created_sources.length === 1 ? '' : 's'}`
                  : '')
                + (convertResult.skipped.length > 0 ? `, skipped ${convertResult.skipped.length}` : '')
                + '.'}
            <button type="button" className="te-convert-dismiss" onClick={() => setConvertResult(null)} aria-label="Dismiss">✕</button>
          </span>
        )}
      </div>

      {/* Empty state */}
      {turns.length === 0 && !showAddForm && (
        <div className="te-empty">
          <div className="te-empty-title">{config.emptyTitle}</div>
          <div className="te-empty-sub">{config.emptySub}</div>
        </div>
      )}

      {/* Turn list */}
      {turns.length > 0 && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleTurnDragEnd}>
          <SortableContext items={turns.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            <div className="te-turn-list">
              {turns.map((turn) => (
                <SortableTurnCard
                  key={turn.id}
                  turn={turn}
                  config={config}
                  damageSources={damageSources}
                  onUpdateTurn={onUpdateTurn}
                  onDeleteTurn={handleDelete}
                  onSetPrimary={handleSetPrimary}
                  onCreateLineItem={onCreateLineItem}
                  onUpdateLineItem={onUpdateLineItem}
                  onDeleteLineItem={onDeleteLineItem}
                  onReorderLineItems={onReorderLineItems}
                  onEditSource={setEditingSource}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      {/* Add form or trigger */}
      {showAddForm ? (
        <AddTurnForm config={config} onCreateTurn={onCreateTurn} onDone={() => setShowAddForm(false)} />
      ) : (
        <button type="button" className="te-add-turn-trigger" onClick={() => setShowAddForm(true)}>
          + Add Turn
        </button>
      )}

      {editingSource && (
        <DamageSourceModal
          source={editingSource}
          onSave={handleSaveSource}
          onClose={() => setEditingSource(null)}
        />
      )}
    </div>
  )
}
