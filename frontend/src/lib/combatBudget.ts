/**
 * TypeScript mirror of the Task 2.2 budget calculator
 * (backend/app/monster_factory/calculators/budget.py) and the Task 2.1
 * dice-math helpers (backend/app/monster_factory/calculators/damage_sources.py),
 * Combat Planner rework Task 4.1.
 *
 * Pure functions only, no API calls. Kept bit-for-bit faithful to the Python
 * originals -- including Python's round-half-to-even `round()` behavior via
 * {@link pythonRound}, since shared/test-vectors/combat_budget.json was
 * generated from the Python implementation.
 *
 * Hit chance is intentionally NOT ported here (expected_values_with_hit_chance
 * in the Python module): hit chance is specific to the active rule system's
 * d20 formula, not a universal budget concept, so callers needing it should
 * call the API (or the rule system's own suggest*ForHitChance methods)
 * instead of duplicating that formula here.
 */

export type BudgetBand = 'under' | 'on target' | 'over'

export interface PartySnapshot {
  party_size: number
  total_hp: number
  lowest_hp: number
  avg_ac: number
  avg_attack_bonus?: number | null
  party_nova: number
  party_sustained: number
}

export interface BudgetSettings {
  nova_rounds: number
  sustained_rounds: number
  tpk_rounds: number
  target_player_hit_pct: number
  target_monster_hit_pct: number
  tolerance_pct?: number
}

export interface AllocationEntry {
  entry_id: string
  count: number
  hp_each: number
  hp_locked?: boolean
  damage_per_round_each: number
}

export interface PerEntryAdjustment {
  damage_multiplier?: number
  expected_uptime?: number
}

export interface ModelAdjustments {
  party_damage_multiplier?: number
  monster_damage_multiplier?: number
  /** Consumed only by hit-chance math, which this module doesn't port. */
  monster_hit_multiplier?: number
  per_entry?: Record<string, PerEntryAdjustment>
}

export interface BudgetAmounts {
  hp_budget: number
  damage_budget_per_round: number
}

export interface BudgetResult {
  raw: BudgetAmounts
  adjusted: BudgetAmounts
}

export interface PerEntryTally {
  group_hp: number
  hp_share_pct: number | null
  group_damage: number
  damage_per_hp: number | null
}

export interface BudgetTally {
  allocated_hp: number
  hp_pct_of_budget: number | null
  hp_band: BudgetBand | null
  monster_damage_per_round: number
  damage_pct_of_budget: number | null
  damage_band: BudgetBand | null
  rounds_to_tpk_current: number | null
  rounds_to_clear_current: number | null
  weakest_pc_clock: number | null
  per_entry: Record<string, PerEntryTally>
}

export interface TallyResult {
  raw: BudgetTally
  adjusted: BudgetTally
}

export const DEFAULT_TOLERANCE_PCT = 10.0

const NEUTRAL_ADJUSTMENTS: ModelAdjustments = {
  party_damage_multiplier: 1.0,
  monster_damage_multiplier: 1.0,
  monster_hit_multiplier: 1.0,
  per_entry: {},
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Python's round(): round-half-to-even, not JS Math.round's round-half-up. */
export function pythonRound(value: number): number {
  const floor = Math.floor(value)
  const diff = value - floor
  if (diff < 0.5) return floor
  if (diff > 0.5) return floor + 1
  return floor % 2 === 0 ? floor : floor + 1
}

function safeDiv(numerator: number, denominator: number): number | null {
  if (denominator === 0) return null
  return numerator / denominator
}

/** Exported for UI meters (e.g. rounds-to-TPK / rounds-to-clear) that compare
 * a current value to a target using the same under/on-target/over scale as
 * the HP and damage budget bands. */
export function band(pct: number | null, tolerancePct: number): BudgetBand | null {
  if (pct === null) return null
  if (pct < 100 - tolerancePct) return 'under'
  if (pct > 100 + tolerancePct) return 'over'
  return 'on target'
}

function entryMultiplier(entry: AllocationEntry, adjustments: ModelAdjustments | null): number {
  if (adjustments === null) return 1.0
  const perEntry = adjustments.per_entry?.[entry.entry_id]
  const damageMultiplier = perEntry?.damage_multiplier ?? 1.0
  const expectedUptime = perEntry?.expected_uptime ?? 1.0
  return (adjustments.monster_damage_multiplier ?? 1.0) * damageMultiplier * expectedUptime
}

function monsterDamagePerRound(entries: AllocationEntry[], adjustments: ModelAdjustments | null): number {
  return entries.reduce(
    (sum, entry) => sum + entry.count * entry.damage_per_round_each * entryMultiplier(entry, adjustments),
    0,
  )
}

// ── Budget ────────────────────────────────────────────────────────────────────

export function computeBudget(
  party: PartySnapshot,
  settings: BudgetSettings,
  adjustments: ModelAdjustments | null = null,
): BudgetResult {
  const adj = adjustments ?? NEUTRAL_ADJUSTMENTS

  const rawHpBudget = settings.nova_rounds * party.party_nova + settings.sustained_rounds * party.party_sustained
  const adjustedHpBudget = rawHpBudget * (adj.party_damage_multiplier ?? 1.0)

  // damage_budget_per_round is a TPK target derived from party HP, not from
  // party or monster output, so it never varies with adjustments.
  const damageBudgetPerRound = party.total_hp / settings.tpk_rounds

  return {
    raw: { hp_budget: rawHpBudget, damage_budget_per_round: damageBudgetPerRound },
    adjusted: { hp_budget: adjustedHpBudget, damage_budget_per_round: damageBudgetPerRound },
  }
}

export function roundsToClear(
  hp: number,
  novaRounds: number,
  partyNova: number,
  partySustained: number,
): number | null {
  if (hp <= 0) return 0.0
  const novaCapacity = novaRounds * partyNova
  if (hp <= novaCapacity) return safeDiv(hp, partyNova)
  const remaining = hp - novaCapacity
  const sustainedRounds = safeDiv(remaining, partySustained)
  if (sustainedRounds === null) return null
  return novaRounds + sustainedRounds
}

function buildTally(
  party: PartySnapshot,
  settings: BudgetSettings,
  entries: AllocationEntry[],
  hpBudget: number,
  damageBudgetPerRound: number,
  partyDamageMultiplier: number,
  monsterAdjustments: ModelAdjustments | null,
): BudgetTally {
  const tolerancePct = settings.tolerance_pct ?? DEFAULT_TOLERANCE_PCT

  const allocatedHp = entries.reduce((sum, entry) => sum + entry.count * entry.hp_each, 0)
  const hpPct = safeDiv(allocatedHp, hpBudget)
  const hpPctOfBudget = hpPct !== null ? hpPct * 100 : null
  const hpBand = band(hpPctOfBudget, tolerancePct)

  const monsterDamage = monsterDamagePerRound(entries, monsterAdjustments)
  const damagePct = safeDiv(monsterDamage, damageBudgetPerRound)
  const damagePctOfBudget = damagePct !== null ? damagePct * 100 : null
  const damageBand = band(damagePctOfBudget, tolerancePct)

  const roundsToTpkCurrent = safeDiv(party.total_hp, monsterDamage)
  const weakestPcClock = safeDiv(party.lowest_hp, monsterDamage)
  const roundsToClearCurrent = roundsToClear(
    allocatedHp,
    settings.nova_rounds,
    party.party_nova * partyDamageMultiplier,
    party.party_sustained * partyDamageMultiplier,
  )

  const perEntry: Record<string, PerEntryTally> = {}
  for (const entry of entries) {
    const groupHp = entry.count * entry.hp_each
    const groupDamage = entry.count * entry.damage_per_round_each * entryMultiplier(entry, monsterAdjustments)
    const hpShare = safeDiv(groupHp, hpBudget)
    perEntry[entry.entry_id] = {
      group_hp: groupHp,
      hp_share_pct: hpShare !== null ? hpShare * 100 : null,
      group_damage: groupDamage,
      damage_per_hp: safeDiv(groupDamage, groupHp),
    }
  }

  return {
    allocated_hp: allocatedHp,
    hp_pct_of_budget: hpPctOfBudget,
    hp_band: hpBand,
    monster_damage_per_round: monsterDamage,
    damage_pct_of_budget: damagePctOfBudget,
    damage_band: damageBand,
    rounds_to_tpk_current: roundsToTpkCurrent,
    rounds_to_clear_current: roundsToClearCurrent,
    weakest_pc_clock: weakestPcClock,
    per_entry: perEntry,
  }
}

export function computeTally(
  party: PartySnapshot,
  settings: BudgetSettings,
  entries: AllocationEntry[],
  adjustments: ModelAdjustments | null = null,
): TallyResult {
  const adj = adjustments ?? NEUTRAL_ADJUSTMENTS
  const budget = computeBudget(party, settings, adjustments)

  const raw = buildTally(
    party, settings, entries, budget.raw.hp_budget, budget.raw.damage_budget_per_round, 1.0, null,
  )
  const adjusted = buildTally(
    party, settings, entries, budget.adjusted.hp_budget, budget.adjusted.damage_budget_per_round,
    adj.party_damage_multiplier ?? 1.0, adj,
  )
  return { raw, adjusted }
}

// ── Hit-chance-adjusted expected values (Task 7.1) ────────────────────────────
// Pure arithmetic over an already-computed hit chance -- the hit chance
// formula itself is rule-system-specific and intentionally NOT ported here
// (see the module doc comment); callers get it from the API.

export interface ExpectedValues {
  expected_damage_per_round: number
  expected_rounds_to_tpk: number | null
}

export function expectedValuesWithHitChance(
  monsterDamagePerRound: number,
  monsterHitChance: number,
  partyTotalHp: number,
): ExpectedValues {
  const expectedDamagePerRound = monsterDamagePerRound * monsterHitChance
  return {
    expected_damage_per_round: expectedDamagePerRound,
    expected_rounds_to_tpk: safeDiv(partyTotalHp, expectedDamagePerRound),
  }
}

// ── Allocation helpers ────────────────────────────────────────────────────────

export function shareToHpEach(sharePct: number, count: number, hpBudget: number): number {
  if (count === 0) return 0
  return pythonRound(((sharePct / 100) * hpBudget) / count)
}

export function hpEachToShare(hpEach: number, count: number, hpBudget: number): number {
  const share = safeDiv(count * hpEach, hpBudget)
  return share !== null ? share * 100 : 0.0
}

export interface DistributeRemainderResult {
  entries: AllocationEntry[]
  residual: number
}

export function distributeRemainder(
  entries: AllocationEntry[],
  hpBudget: number,
  mode: 'proportional' | 'equal' = 'proportional',
): DistributeRemainderResult {
  const allocatedHp = entries.reduce((sum, entry) => sum + entry.count * entry.hp_each, 0)
  const remainder = hpBudget - allocatedHp

  const unlocked = entries.filter((entry) => !entry.hp_locked)
  if (unlocked.length === 0) {
    return { entries: entries.map((entry) => ({ ...entry })), residual: remainder }
  }

  let weights: number[]
  if (mode === 'equal') {
    weights = unlocked.map(() => 1.0)
  } else {
    weights = unlocked.map((entry) => entry.count * entry.hp_each)
    if (weights.every((weight) => weight === 0)) {
      weights = unlocked.map(() => 1.0)
    }
  }
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)

  let distributed = 0.0
  const updatedById = new Map<string, AllocationEntry>()
  unlocked.forEach((entry, i) => {
    const share = remainder * (weights[i] / totalWeight)
    const deltaHpEach = pythonRound(share / entry.count)
    const newHpEach = Math.max(1, entry.hp_each + deltaHpEach)
    distributed += (newHpEach - entry.hp_each) * entry.count
    updatedById.set(entry.entry_id, { ...entry, hp_each: newHpEach })
  })

  const residual = remainder - distributed
  const updatedEntries = entries.map((entry) => updatedById.get(entry.entry_id) ?? { ...entry })
  return { entries: updatedEntries, residual }
}

// ── Dice math (ported from damage_sources.py, Task 2.1) ──────────────────────

export function sourceAverage(
  diceCount: number,
  dieSize: number,
  flatModifier: number,
  averageOverride: number | null = null,
): number {
  if (averageOverride !== null) return averageOverride
  return (diceCount * (dieSize + 1)) / 2 + flatModifier
}

export function formatDiceNotation(diceCount: number, dieSize: number, flatModifier: number): string {
  if (diceCount <= 0) return String(flatModifier)
  const notation = `${diceCount}d${dieSize}`
  if (flatModifier > 0) return `${notation}+${flatModifier}`
  if (flatModifier < 0) return `${notation}${flatModifier}`
  return notation
}
