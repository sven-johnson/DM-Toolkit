import { useEffect } from 'react'
import { band, computeBudget, computeTally, DEFAULT_TOLERANCE_PCT } from '../../lib/combatBudget'
import type { AllocationEntry, BudgetBand, TallyResult } from '../../lib/combatBudget'
import type { SavedEncounter } from '../../types/plannedCombat'
import './PlannedCombat.css'

const BAND_META: Record<BudgetBand, { label: string; icon: string; className: string }> = {
  under: { label: 'Under budget', icon: '↓', className: 'pcb-band--under' },
  'on target': { label: 'On target', icon: '✓', className: 'pcb-band--target' },
  over: { label: 'Over budget', icon: '↑', className: 'pcb-band--over' },
}

function fmt(n: number | null, digits = 1): string {
  return n === null ? '—' : n.toFixed(digits)
}

function allocationEntriesFrom(encounter: SavedEncounter): AllocationEntry[] {
  return encounter.encounter_monsters.map((m) => {
    const resolved = encounter.resolved_entries[m.id]
    return {
      entry_id: m.id,
      count: m.count,
      hp_each: resolved ? Number(resolved.hp_each.value) : 0,
      hp_locked: m.hp_locked,
      damage_per_round_each: resolved ? Number(resolved.damage_per_round.value) : 0,
    }
  })
}

function Meter({
  label, value, budgetValue, band: meterBand, valueDigits = 0,
}: {
  label: string
  value: number | null
  budgetValue: number | null
  band: BudgetBand | null
  valueDigits?: number
}) {
  const meta = meterBand ? BAND_META[meterBand] : null
  return (
    <div className="pcb-meter">
      <span className="pcb-meter-label">{label}</span>
      <span className="pcb-meter-value">
        {fmt(value, valueDigits)} / {fmt(budgetValue, valueDigits)}
      </span>
      {meta && (
        <span className={`pcb-meter-band ${meta.className}`}>
          {meta.icon} {meta.label}
        </span>
      )}
    </div>
  )
}

export function TallyStrip({ encounter }: { encounter: SavedEncounter }) {
  const party = {
    party_size: encounter.party_size,
    total_hp: encounter.party_total_hp,
    lowest_hp: encounter.party_lowest_hp,
    avg_ac: encounter.party_avg_ac,
    avg_attack_bonus: encounter.party_avg_attack_bonus,
    party_nova: encounter.party_nova_damage,
    party_sustained: encounter.party_sustained_damage,
  }
  const settings = {
    nova_rounds: Number(encounter.nova_rounds),
    sustained_rounds: Number(encounter.sustained_rounds),
    tpk_rounds: Number(encounter.tpk_rounds),
    target_player_hit_pct: encounter.target_player_hit_pct,
    target_monster_hit_pct: encounter.target_monster_hit_pct,
  }
  const entries = allocationEntriesFrom(encounter)

  const clientTally = computeTally(party, settings, entries, encounter.model_adjustments)
  const budget = computeBudget(party, settings, encounter.model_adjustments)

  const serverTally = encounter.tally
  const tally: TallyResult = serverTally ?? clientTally
  const t = tally.adjusted

  useEffect(() => {
    if (!serverTally || !import.meta.env.DEV) return
    const a = serverTally.adjusted
    const b = clientTally.adjusted
    const mismatch =
      Math.abs(a.allocated_hp - b.allocated_hp) > 0.01 ||
      Math.abs(a.monster_damage_per_round - b.monster_damage_per_round) > 0.01
    if (mismatch) {
      console.warn('[PlannedCombat] client/server tally mismatch', { client: b, server: a })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverTally, clientTally.adjusted.allocated_hp, clientTally.adjusted.monster_damage_per_round])

  const roundsToTpkPct = t.rounds_to_tpk_current !== null
    ? (t.rounds_to_tpk_current / settings.tpk_rounds) * 100
    : null
  const roundsToTpkBand = band(roundsToTpkPct, DEFAULT_TOLERANCE_PCT)

  const plannedTotalRounds = settings.nova_rounds + settings.sustained_rounds
  const roundsToClearPct = t.rounds_to_clear_current !== null
    ? (t.rounds_to_clear_current / plannedTotalRounds) * 100
    : null
  const roundsToClearBand = band(roundsToClearPct, DEFAULT_TOLERANCE_PCT)

  return (
    <div className="pcb-tally-strip">
      <Meter
        label="HP allocated"
        value={t.allocated_hp}
        budgetValue={budget.adjusted.hp_budget}
        band={t.hp_band}
      />
      <Meter
        label="Monster damage / round"
        value={t.monster_damage_per_round}
        budgetValue={budget.adjusted.damage_budget_per_round}
        band={t.damage_band}
        valueDigits={1}
      />
      <Meter
        label="Rounds to TPK"
        value={t.rounds_to_tpk_current}
        budgetValue={settings.tpk_rounds}
        band={roundsToTpkBand}
        valueDigits={1}
      />
      <Meter
        label="Rounds to clear"
        value={t.rounds_to_clear_current}
        budgetValue={plannedTotalRounds}
        band={roundsToClearBand}
        valueDigits={1}
      />
      <div className="pcb-weakest-line">
        {t.weakest_pc_clock !== null
          ? `Weakest PC drops in about ${t.weakest_pc_clock.toFixed(1)} rounds under focus fire.`
          : 'Weakest PC clock unavailable -- no monster damage allocated yet.'}
      </div>
    </div>
  )
}
