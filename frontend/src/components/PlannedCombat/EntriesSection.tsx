import type { SavedEncounter } from '../../types/plannedCombat'
import { getEncounterTally } from './encounterTally'
import { AllocationBar } from './AllocationBar'
import { DistributeRemainderControl } from './DistributeRemainderControl'
import { EntriesTable } from './EntriesTable'
import { AddEntryRow } from './AddEntryRow'
import './PlannedCombat.css'

export function EntriesSection({ encounter }: { encounter: SavedEncounter }) {
  const { tally, budget } = getEncounterTally(encounter)
  const hpBudget = budget.adjusted.hp_budget

  return (
    <section className="pcb-entries-section">
      <h2>Entries</h2>

      <AllocationBar encounter={encounter} tally={tally} hpBudget={hpBudget} />
      <DistributeRemainderControl encounterId={encounter.id} hpBudget={hpBudget} />
      <EntriesTable encounter={encounter} tally={tally} hpBudget={hpBudget} />
      <AddEntryRow encounterId={encounter.id} />
    </section>
  )
}
