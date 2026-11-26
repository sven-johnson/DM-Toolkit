import { computeBudget, computeTally } from '../../lib/combatBudget'
import type { AllocationEntry, BudgetResult, TallyResult } from '../../lib/combatBudget'
import type { SavedEncounter } from '../../types/plannedCombat'

/** Shared by TallyStrip, the entries table, and the allocation bar so all
 * three read the identical live numbers (Combat Planner rework Task 4.5/4.6). */
export function allocationEntriesFrom(encounter: SavedEncounter): AllocationEntry[] {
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

export function getEncounterTally(
  encounter: SavedEncounter,
): { tally: TallyResult; clientTally: TallyResult; budget: BudgetResult } {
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
  return { tally: encounter.tally ?? clientTally, clientTally, budget }
}
