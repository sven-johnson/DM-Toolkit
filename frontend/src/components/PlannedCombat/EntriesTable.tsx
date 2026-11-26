import type { TallyResult } from '../../lib/combatBudget'
import type { SavedEncounter } from '../../types/plannedCombat'
import { EntryRow } from './EntryRow'
import './PlannedCombat.css'

export function EntriesTable({
  encounter, tally, hpBudget, ruleSystemId,
}: {
  encounter: SavedEncounter
  tally: TallyResult
  hpBudget: number
  ruleSystemId: number | null
}) {
  if (encounter.encounter_monsters.length === 0) {
    return <p className="empty-state">No monsters yet. Add one below.</p>
  }

  return (
    <table className="pcb-entries-table">
      <thead>
        <tr>
          <th>Monster</th>
          <th>AC</th>
          <th>Attack Bonus</th>
          <th>Count</th>
          <th>HP each</th>
          <th>Group HP</th>
          <th>Share %</th>
          <th>Lock</th>
          <th>Dmg/round</th>
          <th>Dmg/HP</th>
          <th>Notes</th>
        </tr>
      </thead>
      <tbody>
        {encounter.encounter_monsters.map((entry) => (
          <EntryRow
            key={entry.id}
            encounterId={encounter.id}
            entry={entry}
            resolved={encounter.resolved_entries[entry.id]}
            perEntryTally={tally.adjusted.per_entry[entry.id]}
            hpBudget={hpBudget}
            ruleSystemId={ruleSystemId}
            partyAvgAttackBonus={encounter.party_avg_attack_bonus}
            partyAvgAc={encounter.party_avg_ac}
            targetPlayerHitPct={encounter.target_player_hit_pct}
            targetMonsterHitPct={encounter.target_monster_hit_pct}
          />
        ))}
      </tbody>
    </table>
  )
}
