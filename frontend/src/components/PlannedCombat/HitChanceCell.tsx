import { useHitChance, useSuggestAttackBonus, useSuggestDefense } from '../../hooks/useCombatStats'
import './PlannedCombat.css'

interface Props {
  ruleSystemId: number | null
  attackBonus: number | null
  defense: number | null
  targetHitChancePct: number
  label: string
  suggestLabel: string
  direction: 'suggest-defense' | 'suggest-attack-bonus'
  onSuggest: (value: number) => void
}

/** "Party hits about N% (target T%)" / "Hits average party AC about N%
 * (target T%)", with a Suggest button. Hit chance always comes from the
 * rule-system API (Task 4.7) -- never computed here. */
export function HitChanceCell({
  ruleSystemId, attackBonus, defense, targetHitChancePct, label, suggestLabel, direction, onSuggest,
}: Props) {
  const { data } = useHitChance(ruleSystemId, attackBonus, defense)
  const suggestDefense = useSuggestDefense()
  const suggestAttackBonus = useSuggestAttackBonus()

  async function handleSuggest() {
    if (!ruleSystemId) return
    const targetHitChance = targetHitChancePct / 100
    if (direction === 'suggest-defense' && attackBonus !== null) {
      onSuggest(await suggestDefense.mutateAsync({ ruleSystemId, attackBonus, targetHitChance }))
    } else if (direction === 'suggest-attack-bonus' && defense !== null) {
      onSuggest(await suggestAttackBonus.mutateAsync({ ruleSystemId, defense, targetHitChance }))
    }
  }

  const pct = data ? Math.round(data.hit_chance * 100) : null

  return (
    <div className="pcb-hit-chance">
      <span>{pct !== null ? `${label} ${pct}%` : `${label} —`} (target {targetHitChancePct}%)</span>
      <button type="button" className="btn-ghost pcb-suggest-btn" onClick={handleSuggest}>
        {suggestLabel}
      </button>
    </div>
  )
}
