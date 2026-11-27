import { describe, expect, test } from 'vitest'
import vectorFile from '../../../shared/test-vectors/combat_budget.json'
import {
  computeBudget,
  computeTally,
  distributeRemainder,
  expectedValuesWithHitChance,
  type AllocationEntry,
  type BudgetSettings,
  type ModelAdjustments,
  type PartySnapshot,
} from './combatBudget'

interface Vector {
  name: string
  function: 'compute_budget' | 'compute_tally' | 'distribute_remainder' | 'expected_values_with_hit_chance'
  args: Record<string, unknown>
  expected: unknown
}

const VECTORS = vectorFile.vectors as Vector[]

/** Mirrors the Python test suite's _assert_close: approximate for numbers
 * (JSON doesn't distinguish int/float the way Python's json module does),
 * exact otherwise, recursing through objects and arrays. */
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
  const args = vector.args

  if (vector.function === 'compute_budget') {
    const party = args.party as PartySnapshot
    const settings = args.settings as BudgetSettings
    const adjustments = args.adjustments as ModelAdjustments | null
    return computeBudget(party, settings, adjustments)
  }

  if (vector.function === 'compute_tally') {
    const party = args.party as PartySnapshot
    const settings = args.settings as BudgetSettings
    const entries = args.entries as AllocationEntry[]
    const adjustments = args.adjustments as ModelAdjustments | null
    return computeTally(party, settings, entries, adjustments)
  }

  if (vector.function === 'distribute_remainder') {
    const entries = args.entries as AllocationEntry[]
    const hpBudget = args.hp_budget as number
    const mode = args.mode as 'proportional' | 'equal'
    return distributeRemainder(entries, hpBudget, mode)
  }

  if (vector.function === 'expected_values_with_hit_chance') {
    return expectedValuesWithHitChance(
      args.monster_damage_per_round as number,
      args.monster_hit_chance as number,
      args.party_total_hp as number,
    )
  }

  throw new Error(`Unknown vector function: ${vector.function}`)
}

describe('combatBudget shared vectors', () => {
  for (const vector of VECTORS) {
    test(vector.name, () => {
      assertClose(runVector(vector), vector.expected)
    })
  }
})

test('neutral adjustments omitted and explicit match each other', () => {
  const omitted = VECTORS.find((v) => v.name === 'neutral_adjustments_omitted')!
  const explicit = VECTORS.find((v) => v.name === 'neutral_adjustments_explicit')!
  expect(omitted.expected).toEqual(explicit.expected)
})
