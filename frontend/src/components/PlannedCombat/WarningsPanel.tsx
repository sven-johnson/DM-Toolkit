import { useCallback, useState } from 'react'
import { useGMProfiles } from '../../hooks/useMonsterFactory'
import { usePartySummary } from '../../hooks/useCombatStats'
import type { SavedEncounter } from '../../types/plannedCombat'
import { getEncounterTally } from './encounterTally'
import { OneShotEntryCheck } from './OneShotEntryCheck'
import './PlannedCombat.css'

interface Warning {
  key: string
  text: string
}

/** Neutral, dismissible, never-blocking warnings (Combat Planner rework
 * Task 4.7). Dismissal is per-viewing-session only, not persisted. */
export function WarningsPanel({ encounter }: { encounter: SavedEncounter }) {
  const { tally } = getEncounterTally(encounter)
  const { data: profiles = [] } = useGMProfiles()
  const profile = profiles.find((p) => p.id === encounter.gm_profile_id)
  const warnOneShot = profile?.warnings?.warn_one_shot_risk ?? true
  const thresholdPct = profile?.lethality?.one_shot_prevention_threshold ?? 0.6

  const { data: partySummary } = usePartySummary(encounter.campaign_id)

  const [oneShotFindings, setOneShotFindings] = useState<Record<string, string | null>>({})
  const handleFinding = useCallback((monsterId: string, text: string | null) => {
    setOneShotFindings((prev) => (prev[monsterId] === text ? prev : { ...prev, [monsterId]: text }))
  }, [])

  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  function dismiss(key: string) {
    setDismissed((prev) => new Set(prev).add(key))
  }

  const lowestHp = encounter.party_lowest_hp
  let lowestHpLabel = `the party's lowest HP (${lowestHp} HP)`
  if (partySummary && partySummary.characters.length > 0) {
    const lowest = partySummary.characters.reduce((a, b) => (b.max_hp < a.max_hp ? b : a))
    lowestHpLabel = `${lowest.character_name}'s ${lowest.max_hp} HP`
  }
  const thresholdHp = thresholdPct * lowestHp

  const uniqueMonsterIds = [...new Set(encounter.encounter_monsters.map((e) => e.monster_stat_block.id))]

  const warnings: Warning[] = []

  if (warnOneShot) {
    for (const id of uniqueMonsterIds) {
      const text = oneShotFindings[id]
      if (text) warnings.push({ key: `one-shot-${id}`, text })
    }
  }

  const { hp_band: hpBand, hp_pct_of_budget: hpPct, damage_band: damageBand, damage_pct_of_budget: damagePct } = tally.adjusted
  if (hpBand && hpBand !== 'on target') {
    warnings.push({
      key: 'hp-band',
      text: `HP allocation is ${hpBand} budget (${hpPct?.toFixed(0)}% of the HP budget). See the tally strip above.`,
    })
  }
  if (damageBand && damageBand !== 'on target') {
    warnings.push({
      key: 'damage-band',
      text: `Monster damage is ${damageBand} budget (${damagePct?.toFixed(0)}% of the damage budget). See the tally strip above.`,
    })
  }

  for (const entry of encounter.encounter_monsters) {
    const resolved = encounter.resolved_entries[entry.id]
    if (resolved && Number(resolved.damage_per_round.value) === 0) {
      warnings.push({
        key: `empty-round-${entry.id}`,
        text: `${resolved.name.value} has no damage sources or an empty standard round.`,
      })
    }
  }

  if (partySummary && !partySummary.has_complete_data && partySummary.incomplete_characters.length > 0) {
    warnings.push({
      key: 'incomplete-characters',
      text: `Party has incomplete characters: ${partySummary.incomplete_characters.join(', ')}.`,
    })
  }

  const visible = warnings.filter((w) => !dismissed.has(w.key))

  return (
    <>
      {uniqueMonsterIds.map((id) => (
        <OneShotEntryCheck
          key={id}
          monsterId={id}
          lowestHpLabel={lowestHpLabel}
          lowestHp={lowestHp}
          thresholdHp={thresholdHp}
          onFinding={handleFinding}
        />
      ))}
      {visible.length > 0 && (
        <div className="pcb-warnings-panel">
          {visible.map((w) => (
            <div key={w.key} className="pcb-warning">
              <span>{w.text}</span>
              <button
                type="button"
                className="pcb-warning-dismiss"
                onClick={() => dismiss(w.key)}
                aria-label={`Dismiss: ${w.text}`}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
