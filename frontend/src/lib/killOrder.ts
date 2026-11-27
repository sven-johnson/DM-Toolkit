/**
 * TypeScript mirror of the Task 6.1 kill-order calculator
 * (backend/app/monster_factory/calculators/kill_order.py), Combat Planner
 * rework Task 6.1 (optional).
 *
 * Pure functions only. Kept bit-for-bit faithful to the Python original --
 * both must pass shared/test-vectors/kill_order.json.
 *
 * Explicitly an approximation: every attack hits, average damage every
 * round, no healing, no overkill waste (excess party damage in a round
 * carries to the next living target in priority order). A monster killed
 * by the party's damage earlier in the same round doesn't deal damage back
 * that round -- also optimistic for the party, since there's no initiative
 * order here to resolve who acts first.
 */
import type { AllocationEntry } from './combatBudget'

export type KillOrderStrategy = 'highest_damage_per_hp' | 'lowest_hp' | 'highest_hp'

export interface KillOrderTarget {
  hp: number
  damage_per_round: number
}

export interface KillOrderRoundResult {
  round: number
  monsters_remaining: number
  hp_remaining: number
  monster_damage_this_round: number
  cumulative_party_damage: number
}

const MAX_ROUNDS = 1000

function expandTargets(entries: AllocationEntry[]): KillOrderTarget[] {
  const targets: KillOrderTarget[] = []
  for (const entry of entries) {
    for (let i = 0; i < entry.count; i++) {
      targets.push({ hp: entry.hp_each, damage_per_round: entry.damage_per_round_each })
    }
  }
  return targets
}

function sortTargets(targets: KillOrderTarget[], strategy: KillOrderStrategy): KillOrderTarget[] {
  const copy = [...targets]
  if (strategy === 'highest_damage_per_hp') {
    return copy.sort((a, b) => {
      const ratioA = a.hp > 0 ? a.damage_per_round / a.hp : Infinity
      const ratioB = b.hp > 0 ? b.damage_per_round / b.hp : Infinity
      return ratioB - ratioA
    })
  }
  if (strategy === 'lowest_hp') {
    return copy.sort((a, b) => a.hp - b.hp)
  }
  if (strategy === 'highest_hp') {
    return copy.sort((a, b) => b.hp - a.hp)
  }
  throw new Error(`Unknown strategy: ${strategy}`)
}

export function simulateKillOrder(
  entries: AllocationEntry[],
  partyNova: number,
  partySustained: number,
  novaRounds: number,
  strategy: KillOrderStrategy,
): KillOrderRoundResult[] {
  const targets = sortTargets(expandTargets(entries), strategy)
  const remainingHp = targets.map((t) => t.hp)
  const damagePerRound = targets.map((t) => t.damage_per_round)

  const results: KillOrderRoundResult[] = []
  let cumulativePartyDamage = 0
  let round = 0

  while (remainingHp.some((hp) => hp > 0) && round < MAX_ROUNDS) {
    round += 1
    const partyDamage = round <= novaRounds ? partyNova : partySustained

    let excess = partyDamage
    for (let i = 0; i < remainingHp.length; i++) {
      if (excess <= 0) break
      if (remainingHp[i] <= 0) continue
      const applied = Math.min(remainingHp[i], excess)
      remainingHp[i] -= applied
      excess -= applied
    }

    const monsterDamageThisRound = remainingHp.reduce(
      (sum, hp, i) => (hp > 0 ? sum + damagePerRound[i] : sum),
      0,
    )
    cumulativePartyDamage += monsterDamageThisRound

    results.push({
      round,
      monsters_remaining: remainingHp.filter((hp) => hp > 0).length,
      hp_remaining: remainingHp.reduce((sum, hp) => (hp > 0 ? sum + hp : sum), 0),
      monster_damage_this_round: monsterDamageThisRound,
      cumulative_party_damage: cumulativePartyDamage,
    })
  }

  return results
}
