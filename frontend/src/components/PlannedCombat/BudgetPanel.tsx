import { useEffect, useRef, useState } from 'react'
import { useProfilePresets } from '../../hooks/useMonsterFactory'
import { useApplyPlannedCombatPreset, useUpdatePlannedCombat } from '../../hooks/usePlannedCombat'
import { computeBudget } from '../../lib/combatBudget'
import type { GlossaryTermKey } from '../../lib/glossary'
import { GlossaryTerm } from '../GlossaryTerm'
import type { CombatDifficultyPreset, SavedEncounter } from '../../types/plannedCombat'
import './PlannedCombat.css'

type FieldKey =
  | 'nova_rounds'
  | 'sustained_rounds'
  | 'tpk_rounds'
  | 'target_player_hit_pct'
  | 'target_monster_hit_pct'

const FIELDS: { key: FieldKey; label: string; step: number; min: number; max?: number; glossaryTerm?: GlossaryTermKey }[] = [
  { key: 'nova_rounds', label: 'Nova rounds', step: 0.5, min: 0.1, glossaryTerm: 'nova_round' },
  { key: 'sustained_rounds', label: 'Sustained rounds', step: 0.5, min: 0.1, glossaryTerm: 'sustained_round' },
  { key: 'tpk_rounds', label: 'TPK rounds', step: 0.5, min: 0.1, glossaryTerm: 'tpk_rounds' },
  { key: 'target_player_hit_pct', label: 'Target player hit %', step: 1, min: 5, max: 95 },
  { key: 'target_monster_hit_pct', label: 'Target monster hit %', step: 1, min: 5, max: 95 },
]

function fieldValuesFrom(encounter: SavedEncounter): Record<FieldKey, number> {
  return {
    nova_rounds: Number(encounter.nova_rounds),
    sustained_rounds: Number(encounter.sustained_rounds),
    tpk_rounds: Number(encounter.tpk_rounds),
    target_player_hit_pct: encounter.target_player_hit_pct,
    target_monster_hit_pct: encounter.target_monster_hit_pct,
  }
}

export function BudgetPanel({ encounter, gmProfileId }: { encounter: SavedEncounter; gmProfileId: string | null }) {
  const { data: presets = [] } = useProfilePresets(gmProfileId)
  const applyPreset = useApplyPlannedCombatPreset(encounter.id)
  const updateCombat = useUpdatePlannedCombat(encounter.id)

  const [values, setValues] = useState<Record<FieldKey, number>>(() => fieldValuesFrom(encounter))
  const pendingRef = useRef<Partial<Record<FieldKey, number>>>({})
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setValues(fieldValuesFrom(encounter))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    encounter.nova_rounds, encounter.sustained_rounds, encounter.tpk_rounds,
    encounter.target_player_hit_pct, encounter.target_monster_hit_pct,
  ])

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current)
  }, [])

  function setField(key: FieldKey, value: number) {
    setValues((prev) => ({ ...prev, [key]: value }))
    pendingRef.current[key] = value
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      const payload = pendingRef.current
      pendingRef.current = {}
      updateCombat.mutate(payload)
    }, 600)
  }

  const selectedPreset: CombatDifficultyPreset | null =
    presets.find((p) => p.id === encounter.preset_id) ?? null

  const budget = computeBudget(
    {
      party_size: encounter.party_size,
      total_hp: encounter.party_total_hp,
      lowest_hp: encounter.party_lowest_hp,
      avg_ac: encounter.party_avg_ac,
      avg_attack_bonus: encounter.party_avg_attack_bonus,
      party_nova: encounter.party_nova_damage,
      party_sustained: encounter.party_sustained_damage,
    },
    {
      nova_rounds: values.nova_rounds,
      sustained_rounds: values.sustained_rounds,
      tpk_rounds: values.tpk_rounds,
      target_player_hit_pct: values.target_player_hit_pct,
      target_monster_hit_pct: values.target_monster_hit_pct,
    },
    encounter.model_adjustments,
  )

  return (
    <section className="pcb-budget-panel">
      <h2>Budget</h2>

      <div className="pcb-preset-row">
        <label htmlFor="pcb-preset">
          <GlossaryTerm term="preset">Preset</GlossaryTerm>
        </label>
        <select
          id="pcb-preset"
          className="input"
          value={encounter.preset_id ?? ''}
          onChange={(e) => {
            if (e.target.value) applyPreset.mutate({ preset_id: e.target.value })
          }}
        >
          <option value="">Custom</option>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>

      <div className="pcb-field-grid">
        {FIELDS.map((f) => {
          const edited = selectedPreset !== null && selectedPreset[f.key] !== values[f.key]
          return (
            <div className="pcb-field" key={f.key}>
              <label htmlFor={`pcb-budget-${f.key}`}>
                {f.glossaryTerm ? <GlossaryTerm term={f.glossaryTerm}>{f.label}</GlossaryTerm> : f.label}
                {edited && <span className="pcb-edited-badge"> (edited)</span>}
              </label>
              <input
                id={`pcb-budget-${f.key}`}
                className="input"
                type="number"
                step={f.step}
                min={f.min}
                max={f.max}
                value={values[f.key]}
                onChange={(e) => setField(f.key, Number(e.target.value))}
              />
            </div>
          )
        })}
      </div>

      <div className="pcb-derived">
        <div>
          <span className="pcb-derived-label"><GlossaryTerm term="hp_budget">HP budget</GlossaryTerm></span>
          <span className="pcb-derived-value">{budget.adjusted.hp_budget.toFixed(1)}</span>
          <span className="pcb-formula">nova rounds × party nova + sustained rounds × party sustained</span>
        </div>
        <div>
          <span className="pcb-derived-label"><GlossaryTerm term="damage_budget">Damage budget / round</GlossaryTerm></span>
          <span className="pcb-derived-value">{budget.adjusted.damage_budget_per_round.toFixed(1)}</span>
          <span className="pcb-formula">party total HP ÷ TPK rounds</span>
        </div>
      </div>
    </section>
  )
}
