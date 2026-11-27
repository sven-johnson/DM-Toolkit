import { expect, test } from 'vitest'
import vectorFile from '../../../shared/test-vectors/kill_order.json'
import { simulateKillOrder, type KillOrderStrategy } from './killOrder'
import type { AllocationEntry } from './combatBudget'

interface Vector {
  name: string
  function: 'simulate_kill_order'
  args: {
    entries: AllocationEntry[]
    party_nova: number
    party_sustained: number
    nova_rounds: number
    strategy: KillOrderStrategy
  }
  expected: unknown
}

const VECTORS = vectorFile.vectors as Vector[]

function assertClose(actual: unknown, expected: unknown, path = ''): void {
  if (expected === null) {
    expect(actual, path).toBeNull()
  } else if (typeof expected === 'number') {
    expect(actual, path).toBeCloseTo(expected, 6)
  } else if (Array.isArray(expected)) {
    expect(Array.isArray(actual), path).toBe(true)
    const actualArr = actual as unknown[]
    expect(actualArr.length, path).toBe(expected.length)
    expected.forEach((value, i) => assertClose(actualArr[i], value, `${path}[${i}]`))
  } else if (typeof expected === 'object') {
    for (const [key, value] of Object.entries(expected)) {
      assertClose((actual as Record<string, unknown>)[key], value, `${path}.${key}`)
    }
  } else {
    expect(actual, path).toBe(expected)
  }
}

function runVector(vector: Vector): unknown {
  const { entries, party_nova, party_sustained, nova_rounds, strategy } = vector.args
  return simulateKillOrder(entries, party_nova, party_sustained, nova_rounds, strategy)
}

for (const vector of VECTORS) {
  test(`shared vector: ${vector.name}`, () => {
    assertClose(runVector(vector), vector.expected)
  })
}

test('killing the glass cannon first minimizes cumulative party damage', () => {
  const entries: AllocationEntry[] = [
    { entry_id: 'tough', count: 1, hp_each: 50, damage_per_round_each: 20 },
    { entry_id: 'glass_cannon', count: 1, hp_each: 10, damage_per_round_each: 15 },
    { entry_id: 'moderate', count: 1, hp_each: 30, damage_per_round_each: 5 },
  ]
  const totals = Object.fromEntries(
    (['lowest_hp', 'highest_hp', 'highest_damage_per_hp'] as KillOrderStrategy[]).map((strategy) => {
      const result = simulateKillOrder(entries, 25, 15, 1, strategy)
      return [strategy, result[result.length - 1].cumulative_party_damage]
    }),
  )
  expect(totals.highest_damage_per_hp).toBeLessThan(totals.lowest_hp)
  expect(totals.lowest_hp).toBeLessThan(totals.highest_hp)
})

test('zero monster count returns no rounds', () => {
  expect(simulateKillOrder([], 10, 5, 1, 'lowest_hp')).toEqual([])
})

test('zero party damage stops at the safety valve instead of hanging', () => {
  const entries: AllocationEntry[] = [{ entry_id: 'e', count: 1, hp_each: 10, damage_per_round_each: 1 }]
  const result = simulateKillOrder(entries, 0, 0, 1, 'lowest_hp')
  expect(result).toHaveLength(1000)
  expect(result[result.length - 1].monsters_remaining).toBe(1)
})

test('unknown strategy throws', () => {
  const entries: AllocationEntry[] = [{ entry_id: 'e', count: 1, hp_each: 10, damage_per_round_each: 1 }]
  expect(() => simulateKillOrder(entries, 10, 5, 1, 'nonexistent_strategy' as KillOrderStrategy)).toThrow()
})
