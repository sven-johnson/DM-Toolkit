import { useParams, useSearchParams } from 'react-router-dom'
import { usePartySummary } from '../hooks/useCombatStats'
import { usePlannedCombat } from '../hooks/usePlannedCombat'
import { TallyStrip } from '../components/PlannedCombat/TallyStrip'
import { AllocationBar } from '../components/PlannedCombat/AllocationBar'
import { getEncounterTally } from '../components/PlannedCombat/encounterTally'
import type { SavedEncounter } from '../types/plannedCombat'
import './PlannedCombatSummaryPage.css'

/** Read-only restatement of PartyStrip's campaign-linked table (no "Refresh
 * party" button, no manual-entry inputs) -- this page never mutates anything. */
function SummaryPartyStrip({ encounter }: { encounter: SavedEncounter }) {
  const { data: partySummary } = usePartySummary(encounter.campaign_id)

  if (!encounter.campaign_id || !partySummary || partySummary.characters.length === 0) {
    return (
      <section className="pcb-party-strip">
        <h2>Party</h2>
        <table className="pcb-party-table">
          <tbody>
            <tr><td>Size</td><td>{encounter.party_size}</td></tr>
            <tr><td>Total HP</td><td>{encounter.party_total_hp}</td></tr>
            <tr><td>Lowest HP</td><td>{encounter.party_lowest_hp}</td></tr>
            <tr><td>Avg AC</td><td>{encounter.party_avg_ac}</td></tr>
            <tr><td>Nova damage</td><td>{encounter.party_nova_damage.toFixed(1)}</td></tr>
            <tr><td>Sustained damage</td><td>{encounter.party_sustained_damage.toFixed(1)}</td></tr>
          </tbody>
        </table>
      </section>
    )
  }

  return (
    <section className="pcb-party-strip">
      <h2>Party</h2>
      <table className="pcb-party-table">
        <thead>
          <tr><th>Name</th><th>HP</th><th>AC</th><th>Nova</th><th>Sustained</th></tr>
        </thead>
        <tbody>
          {partySummary.characters.map((c) => (
            <tr key={c.character_id}>
              <td>{c.character_name}</td>
              <td>{c.max_hp}</td>
              <td>{c.armor_class}</td>
              <td>{c.nova_damage.toFixed(1)}</td>
              <td>{c.sustained_damage_per_round.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

/** Read-only restatement of EntriesTable (plain text, no inputs or mutation
 * hooks) -- the full EntriesTable is an editing UI, wrong for a screenshot/
 * screen-recording view. */
function SummaryEntriesTable({ encounter }: { encounter: SavedEncounter }) {
  const { tally } = getEncounterTally(encounter)

  if (encounter.encounter_monsters.length === 0) {
    return <p className="status-text">No monsters in this combat yet.</p>
  }

  return (
    <table className="pcb-entries-table pcs-entries-table">
      <thead>
        <tr>
          <th>Monster</th><th>AC</th><th>Attack Bonus</th><th>Count</th>
          <th>HP each</th><th>Group HP</th><th>Dmg/round</th>
        </tr>
      </thead>
      <tbody>
        {encounter.encounter_monsters.map((entry) => {
          const resolved = encounter.resolved_entries[entry.id]
          const perEntry = tally.adjusted.per_entry[entry.id]
          const monster = entry.monster_stat_block
          const name = resolved ? String(resolved.name.value) : monster.name
          const ac = resolved ? Number(resolved.ac.value) : monster.ac
          const attackBonus = resolved ? Number(resolved.attack_bonus.value) : monster.attack_bonus
          const hpEach = resolved ? Number(resolved.hp_each.value) : monster.hp
          return (
            <tr key={entry.id}>
              <td>{name}</td>
              <td>{ac}</td>
              <td>+{attackBonus}</td>
              <td>{entry.count}</td>
              <td>{hpEach}</td>
              <td>{perEntry?.group_hp ?? entry.count * hpEach}</td>
              <td>{perEntry?.group_damage !== undefined ? perEntry.group_damage.toFixed(1) : '—'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function PlannedCombatSummaryPage() {
  const { combatId } = useParams<{ combatId: string }>()
  const [searchParams] = useSearchParams()
  const clean = searchParams.get('clean') === '1'

  const { data: encounter, isLoading, isError } = usePlannedCombat(combatId ?? null)

  if (isLoading) {
    return (
      <div className="pcs-page">
        <p className="status-text">Loading…</p>
      </div>
    )
  }

  if (isError || !encounter) {
    return (
      <div className="pcs-page">
        <p className="status-text error">Combat not found.</p>
      </div>
    )
  }

  const { tally, budget } = getEncounterTally(encounter)

  return (
    <div className={clean ? 'pcs-page pcs-page--clean' : 'pcs-page'}>
      {!clean && <h1 className="pcs-title">{encounter.name}</h1>}
      <TallyStrip encounter={encounter} />
      <SummaryPartyStrip encounter={encounter} />
      <AllocationBar encounter={encounter} tally={tally} hpBudget={budget.adjusted.hp_budget} />
      <SummaryEntriesTable encounter={encounter} />
    </div>
  )
}
