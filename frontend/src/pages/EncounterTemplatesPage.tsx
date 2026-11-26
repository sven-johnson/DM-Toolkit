import { useRef, useState } from 'react'
import {
  useDeleteEncounterTemplate,
  useEncounterTemplates,
  useUpdateEncounterTemplateSlot,
} from '../hooks/useMonsterFactory'
import type { EncounterTemplate, EncounterTemplateSlot } from '../types/monsterFactory'
import './EncounterTemplatesPage.css'

type SlotPatch = Partial<{
  label: string | null; default_count: number; hp_share_pct: number; damage_share_pct: number; attacks_per_round: number
}>

function SlotRow({ templateId, slot }: { templateId: string; slot: EncounterTemplateSlot }) {
  const updateSlot = useUpdateEncounterTemplateSlot()
  const [label, setLabel] = useState(slot.label ?? '')
  const [count, setCount] = useState(slot.default_count)
  const [hpShare, setHpShare] = useState(slot.hp_share_pct ?? 0)
  const [damageShare, setDamageShare] = useState(slot.damage_share_pct ?? 0)
  const [attacks, setAttacks] = useState(slot.attacks_per_round ?? 1)

  const pendingRef = useRef<SlotPatch>({})
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function save(patch: SlotPatch) {
    Object.assign(pendingRef.current, patch)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      const payload = pendingRef.current
      pendingRef.current = {}
      updateSlot.mutate({ templateId, slotId: slot.id, ...payload })
    }, 600)
  }

  const slotDisplayName = slot.label || slot.combat_role.name

  return (
    <tr>
      <td>{slot.combat_role.name}</td>
      <td>
        <input
          className="input et-input"
          value={label}
          placeholder={slot.combat_role.name}
          onChange={(e) => { setLabel(e.target.value); save({ label: e.target.value || null }) }}
          aria-label={`Label for ${slotDisplayName} slot`}
        />
      </td>
      <td>
        <input
          className="input et-input" type="number" min={1} value={count}
          onChange={(e) => { const v = Number(e.target.value); setCount(v); save({ default_count: v }) }}
          aria-label={`Count for ${slotDisplayName} slot`}
        />
      </td>
      <td>
        <input
          className="input et-input" type="number" min={0} max={100} value={hpShare}
          onChange={(e) => { const v = Number(e.target.value); setHpShare(v); save({ hp_share_pct: v }) }}
          aria-label={`HP share for ${slotDisplayName} slot`}
        />
      </td>
      <td>
        <input
          className="input et-input" type="number" min={0} max={100} value={damageShare}
          onChange={(e) => { const v = Number(e.target.value); setDamageShare(v); save({ damage_share_pct: v }) }}
          aria-label={`Damage share for ${slotDisplayName} slot`}
        />
      </td>
      <td>
        <input
          className="input et-input" type="number" min={1} value={attacks}
          onChange={(e) => { const v = Number(e.target.value); setAttacks(v); save({ attacks_per_round: v }) }}
          aria-label={`Attacks per round for ${slotDisplayName} slot`}
        />
      </td>
    </tr>
  )
}

function TemplateEditor({ template }: { template: EncounterTemplate }) {
  const slots = template.slots ?? []
  const hpSum = slots.reduce((s, slot) => s + (slot.hp_share_pct ?? 0), 0)
  const damageSum = slots.reduce((s, slot) => s + (slot.damage_share_pct ?? 0), 0)

  return (
    <div className="et-editor">
      <table className="et-slot-table">
        <thead>
          <tr>
            <th>Role</th>
            <th>Label</th>
            <th>Count</th>
            <th>HP share %</th>
            <th>Damage share %</th>
            <th>Attacks/round</th>
          </tr>
        </thead>
        <tbody>
          {slots.map((slot) => <SlotRow key={slot.id} templateId={template.id} slot={slot} />)}
        </tbody>
      </table>
      <p className={`et-share-sum${hpSum !== 100 ? ' et-share-sum--off' : ''}`}>
        HP share total: {hpSum}% {hpSum !== 100 && '(does not total 100%)'}
      </p>
      <p className={`et-share-sum${damageSum !== 100 ? ' et-share-sum--off' : ''}`}>
        Damage share total: {damageSum}% {damageSum !== 100 && '(does not total 100%)'}
      </p>
    </div>
  )
}

export function EncounterTemplatesPage() {
  const { data: templates = [], isLoading, isError } = useEncounterTemplates()
  const deleteTemplate = useDeleteEncounterTemplate()
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  return (
    <div className="page">
      <div className="page-header">
        <h1>Encounter Templates</h1>
      </div>

      {isError && <div className="status-text error">Failed to load templates.</div>}
      {isLoading && <div className="status-text">Loading…</div>}

      {!isLoading && !isError && (
        <ul className="et-list">
          {templates.map((t) => (
            <li key={t.id} className="et-card">
              <div className="et-card-header">
                <div>
                  <strong>{t.name}</strong>
                  {!t.is_custom && <span className="et-seeded-badge">Seeded</span>}
                  {t.description && <p className="et-description">{t.description}</p>}
                </div>
                <div className="et-card-actions">
                  {t.is_custom && (
                    <button type="button" className="btn-ghost" onClick={() => setExpandedId(expandedId === t.id ? null : t.id)}>
                      {expandedId === t.id ? 'Close' : 'Edit'}
                    </button>
                  )}
                  {t.is_custom && (
                    <button type="button" className="btn-ghost" onClick={() => setConfirmDeleteId(t.id)}>
                      Delete
                    </button>
                  )}
                </div>
              </div>

              <ul className="et-composition">
                {(t.slots ?? []).map((s) => (
                  <li key={s.id}>
                    {s.default_count}× {s.label ?? s.combat_role.name}
                    {s.hp_share_pct !== null ? ` — ${s.hp_share_pct}% HP` : ''}
                    {s.damage_share_pct !== null ? ` / ${s.damage_share_pct}% dmg` : ''}
                  </li>
                ))}
              </ul>

              {t.is_custom && expandedId === t.id && <TemplateEditor template={t} />}

              {confirmDeleteId === t.id && (
                <div className="et-confirm">
                  <span>Delete "{t.name}"?</span>
                  <button type="button" className="btn-ghost" onClick={() => setConfirmDeleteId(null)}>Cancel</button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => { deleteTemplate.mutate(t.id); setConfirmDeleteId(null) }}
                  >
                    Yes, delete
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
