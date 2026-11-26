import type { TallyResult } from '../../lib/combatBudget'
import type { SavedEncounter } from '../../types/plannedCombat'
import { EntryRow } from './EntryRow'
import './PlannedCombat.css'

export function EntriesTable({
  encounter, tally, hpBudget,
}: {
  encounter: SavedEncounter
  tally: TallyResult
  hpBudget: number
}) {
  if (encounter.encounter_monsters.length === 0) {
    return <p className="empty-state">No monsters yet. Add one below.</p>
  }

  return (
    <table className="pcb-entries-table">
      <thead>
        <tr>
          <th>Monster</th>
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
          />
        ))}
      </tbody>
    </table>
  )
}
