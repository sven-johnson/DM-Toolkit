import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { usePartySummary } from '../../hooks/useCombatStats'
import { useRefreshPlannedCombatParty, useUpdatePlannedCombat } from '../../hooks/usePlannedCombat'
import type { SavedEncounter } from '../../types/plannedCombat'
import './PlannedCombat.css'

type ManualKey =
  | 'party_size'
  | 'party_avg_level'
  | 'party_total_hp'
  | 'party_lowest_hp'
  | 'party_avg_ac'
  | 'party_nova_damage'
  | 'party_sustained_damage'

const MANUAL_FIELDS: { key: ManualKey; label: string; min: number; max?: number }[] = [
  { key: 'party_size', label: 'Party size', min: 1 },
  { key: 'party_avg_level', label: 'Avg level', min: 1, max: 20 },
  { key: 'party_total_hp', label: 'Total HP', min: 0 },
  { key: 'party_lowest_hp', label: 'Lowest HP', min: 0 },
  { key: 'party_avg_ac', label: 'Avg AC', min: 0 },
  { key: 'party_nova_damage', label: 'Nova damage', min: 0 },
  { key: 'party_sustained_damage', label: 'Sustained damage', min: 0 },
]

function manualValuesFrom(encounter: SavedEncounter): Record<ManualKey, number> {
  return {
    party_size: encounter.party_size,
    party_avg_level: encounter.party_avg_level,
    party_total_hp: encounter.party_total_hp,
    party_lowest_hp: encounter.party_lowest_hp,
    party_avg_ac: encounter.party_avg_ac,
    party_nova_damage: encounter.party_nova_damage,
    party_sustained_damage: encounter.party_sustained_damage,
  }
}

export function PartyStrip({ encounter }: { encounter: SavedEncounter }) {
  const hasCampaign = encounter.campaign_id !== null
  const { data: partySummary, isLoading: partyLoading } = usePartySummary(encounter.campaign_id)
  const refreshParty = useRefreshPlannedCombatParty(encounter.id)
  const updateCombat = useUpdatePlannedCombat(encounter.id)

  const [manual, setManual] = useState<Record<ManualKey, number>>(() => manualValuesFrom(encounter))
  const pendingRef = useRef<Partial<Record<ManualKey, number>>>({})
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setManual(manualValuesFrom(encounter))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    encounter.party_size, encounter.party_avg_level, encounter.party_total_hp,
    encounter.party_lowest_hp, encounter.party_avg_ac, encounter.party_nova_damage,
    encounter.party_sustained_damage,
  ])

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current)
  }, [])

  function setManualField(key: ManualKey, value: number) {
    setManual((prev) => ({ ...prev, [key]: value }))
    pendingRef.current[key] = value
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      const payload = pendingRef.current
      pendingRef.current = {}
      updateCombat.mutate(payload)
    }, 600)
  }

  if (!hasCampaign) {
    return (
      <section className="pcb-party-strip">
        <div className="pcb-section-header">
          <h2>Party</h2>
          <span className="pcb-hint">No campaign linked — enter party values manually.</span>
        </div>
        <div className="pcb-manual-party-grid">
          {MANUAL_FIELDS.map((f) => (
            <label key={f.key} htmlFor={`pcb-manual-${f.key}`}>
              {f.label}
              <input
                id={`pcb-manual-${f.key}`}
                className="input"
                type="number"
                min={f.min}
                max={f.max}
                value={manual[f.key]}
                onChange={(e) => setManualField(f.key, Number(e.target.value))}
              />
            </label>
          ))}
        </div>
      </section>
    )
  }

  let bannerKind: 'green' | 'amber' | 'info' | null = null
  if (!partyLoading && partySummary) {
    if (partySummary.party_size === 0 || partySummary.characters.length === 0) bannerKind = 'info'
    else if (partySummary.has_complete_data) bannerKind = 'green'
    else bannerKind = 'amber'
  }

  return (
    <section className="pcb-party-strip">
      <div className="pcb-section-header">
        <h2>Party</h2>
        <button
          type="button"
          className="btn-ghost"
          onClick={() => refreshParty.mutate()}
          disabled={refreshParty.isPending}
        >
          {refreshParty.isPending ? 'Refreshing…' : 'Refresh party'}
        </button>
      </div>

      {bannerKind === 'green' && (
        <div className="pcb-banner pcb-banner--green">✓ Party loaded from campaign characters.</div>
      )}
      {bannerKind === 'amber' && partySummary && (
        <div className="pcb-banner pcb-banner--amber">
          ⚠ Some characters are missing combat data: {partySummary.incomplete_characters.join(', ')}.{' '}
          <Link to="/characters">Set up combat stats →</Link>
        </div>
      )}
      {bannerKind === 'info' && (
        <div className="pcb-banner pcb-banner--info">
          ℹ No characters found in this campaign. <Link to="/characters">Go to Characters →</Link>
        </div>
      )}

      {partyLoading && <div className="status-text">Loading party…</div>}

      {!partyLoading && partySummary && partySummary.characters.length > 0 && (
        <table className="pcb-party-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>HP</th>
              <th>AC</th>
              <th>Nova</th>
              <th>Sustained</th>
            </tr>
          </thead>
          <tbody>
            {partySummary.characters.map((c) => (
              <tr key={c.character_id}>
                <td>{c.character_name}</td>
                <td>{c.max_hp}</td>
                <td>{c.armor_class}</td>
                <td>{c.nova_damage.toFixed(1)}</td>
                <td>{c.sustained_damage_per_round.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              <td>{partySummary.total_hp}</td>
              <td>{partySummary.avg_ac.toFixed(1)} avg</td>
              <td>{partySummary.party_nova.toFixed(1)}</td>
              <td>{partySummary.party_sustained.toFixed(1)}</td>
            </tr>
            <tr>
              <td colSpan={5}>Lowest HP: {partySummary.lowest_hp}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </section>
  )
}
