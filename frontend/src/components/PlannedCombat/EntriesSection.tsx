import { useEncounterRuleSystemId } from '../../hooks/useCombatStats'
import type { SavedEncounter } from '../../types/plannedCombat'
import { getEncounterTally } from './encounterTally'
import { AllocationBar } from './AllocationBar'
import { DistributeRemainderControl } from './DistributeRemainderControl'
import { EntriesTable } from './EntriesTable'
import { AddEntryRow } from './AddEntryRow'
import { PartyAttackBonusInput } from './PartyAttackBonusInput'
import { SaveAsTemplateButton } from './SaveAsTemplateButton'
import './PlannedCombat.css'

export function EntriesSection({ encounter }: { encounter: SavedEncounter }) {
  const { tally, budget } = getEncounterTally(encounter)
  const hpBudget = budget.adjusted.hp_budget
  const ruleSystemId = useEncounterRuleSystemId(encounter.campaign_id)

  return (
    <section className="pcb-entries-section">
      <div className="pcb-section-header">
        <h2>Entries</h2>
        <SaveAsTemplateButton encounterId={encounter.id} />
      </div>

      {encounter.party_avg_attack_bonus === null && (
        <PartyAttackBonusInput encounterId={encounter.id} />
      )}

      <AllocationBar encounter={encounter} tally={tally} hpBudget={hpBudget} />
      <DistributeRemainderControl encounterId={encounter.id} hpBudget={hpBudget} />
      <EntriesTable encounter={encounter} tally={tally} hpBudget={hpBudget} ruleSystemId={ruleSystemId} />
      <AddEntryRow encounterId={encounter.id} />
    </section>
  )
}
