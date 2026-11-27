import { useEffect, useState } from 'react'
import { useGMProfiles } from '../../hooks/useMonsterFactory'
import { useEncounterRuleSystemId, useHitChance } from '../../hooks/useCombatStats'
import { expectedValuesWithHitChance } from '../../lib/combatBudget'
import type { SavedEncounter } from '../../types/plannedCombat'
import { allocationEntriesFrom, getEncounterTally } from './encounterTally'
import './PlannedCombat.css'

function fmt(n: number, digits = 1): string {
  return n.toFixed(digits)
}

/** Step-by-step, plain-language rendering of this combat's live budget/tally
 * numbers, plus an informational hit-chance-adjusted line (Combat Planner
 * rework Task 7.1). Defaults open/closed from the GM profile's existing
 * show_math setting, but is always a per-viewer toggle from there. */
export function ShowMathPanel({ encounter, gmProfileId }: { encounter: SavedEncounter; gmProfileId: string | null }) {
  const { data: profiles = [] } = useGMProfiles()
  const profile = profiles.find((p) => p.id === gmProfileId)
  const defaultOpen = profile?.warnings?.show_math ?? false

  const [open, setOpen] = useState(defaultOpen)
  const [userToggled, setUserToggled] = useState(false)
  useEffect(() => {
    if (!userToggled) setOpen(defaultOpen)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultOpen])

  const { tally, budget } = getEncounterTally(encounter)
  const t = tally.adjusted

  const entries = allocationEntriesFrom(encounter)
  const monsterDamageTerms = entries
    .filter((e) => e.count > 0)
    .map((e) => `${e.count} × ${fmt(e.damage_per_round_each)}`)
    .join(' + ') || '0'

  // Damage-weighted average monster attack bonus, so "monster hit chance"
  // means something for a combat with several different monsters.
  const totalDamage = entries.reduce((sum, e) => sum + e.count * e.damage_per_round_each, 0)
  const weightedAttackBonus = totalDamage > 0
    ? entries.reduce((sum, e) => {
        const resolved = encounter.resolved_entries[e.entry_id]
        const attackBonus = resolved ? Number(resolved.attack_bonus.value) : 0
        return sum + attackBonus * (e.count * e.damage_per_round_each)
      }, 0) / totalDamage
    : null

  const ruleSystemId = useEncounterRuleSystemId(encounter.campaign_id)
  const { data: hitChanceData } = useHitChance(ruleSystemId, weightedAttackBonus, encounter.party_avg_ac)
  const monsterHitChance = hitChanceData?.hit_chance ?? null

  const expected = monsterHitChance !== null
    ? expectedValuesWithHitChance(t.monster_damage_per_round, monsterHitChance, encounter.party_total_hp)
    : null

  return (
    <section className="pcb-show-math-panel">
      <button
        type="button"
        className="btn-ghost pcb-show-math-toggle"
        onClick={() => { setUserToggled(true); setOpen((o) => !o) }}
        aria-expanded={open}
      >
        {open ? '▾' : '▸'} Show the math
      </button>

      {open && (
        <div className="pcb-show-math-body">
          <p className="pcb-show-math-step">
            HP budget: {fmt(Number(encounter.nova_rounds))} nova rounds × {fmt(encounter.party_nova_damage)}
            {' '}+ {fmt(Number(encounter.sustained_rounds))} sustained rounds × {fmt(encounter.party_sustained_damage)}
            {' '}= <strong>{fmt(budget.adjusted.hp_budget)}</strong>
          </p>
          <p className="pcb-show-math-step">
            Damage budget: party HP {fmt(encounter.party_total_hp)} / {fmt(Number(encounter.tpk_rounds))} rounds to TPK
            {' '}= <strong>{fmt(budget.adjusted.damage_budget_per_round)}</strong> per round
          </p>
          <p className="pcb-show-math-step">
            Monster damage now: {monsterDamageTerms} = <strong>{fmt(t.monster_damage_per_round)}</strong> per round
          </p>
          <p className="pcb-show-math-step">
            Rounds to TPK now: {fmt(encounter.party_total_hp)} / {fmt(t.monster_damage_per_round)}
            {' '}= <strong>{t.rounds_to_tpk_current !== null ? fmt(t.rounds_to_tpk_current) : '—'}</strong>
          </p>

          <p className="pcb-show-math-hitchance">
            If the numbers all hit versus expected with hit chance:{' '}
            <strong>{fmt(t.monster_damage_per_round)}</strong> per round
            {' / '}
            <strong>{t.rounds_to_tpk_current !== null ? fmt(t.rounds_to_tpk_current) : '—'}</strong> rounds to TPK
            {' versus '}
            {expected ? (
              <>
                <strong>{fmt(expected.expected_damage_per_round)}</strong> per round
                {' / '}
                <strong>{expected.expected_rounds_to_tpk !== null ? fmt(expected.expected_rounds_to_tpk) : '—'}</strong> rounds to TPK
                {monsterHitChance !== null && ` (monster hit chance ${(monsterHitChance * 100).toFixed(0)}%)`}
              </>
            ) : (
              <em>hit chance unavailable</em>
            )}
          </p>
        </div>
      )}
    </section>
  )
}
