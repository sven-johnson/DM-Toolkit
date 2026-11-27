import type { TallyResult } from '../../lib/combatBudget'
import type { SavedEncounter } from '../../types/plannedCombat'
import { GlossaryTerm } from '../GlossaryTerm'
import './PlannedCombat.css'

const SEGMENT_COLORS = [
  '#5b6aff', '#4caf80', '#de9c00', '#a34e2f', '#8489BA', '#5D99C1', '#c88c10', '#6b7280',
]

export function AllocationBar({
  encounter, tally, hpBudget,
}: {
  encounter: SavedEncounter
  tally: TallyResult
  hpBudget: number
}) {
  const perEntry = tally.adjusted.per_entry
  const allocatedHp = tally.adjusted.allocated_hp

  if (hpBudget <= 0) {
    return <p className="pcb-hint">Set an HP budget above to see the <GlossaryTerm term="allocation">allocation</GlossaryTerm> bar.</p>
  }

  const segments = encounter.encounter_monsters.map((entry, i) => {
    const resolved = encounter.resolved_entries[entry.id]
    const groupHp = perEntry[entry.id]?.group_hp ?? 0
    const name = resolved?.name.value ?? entry.monster_stat_block.name
    const widthPct = Math.min(100, (groupHp / hpBudget) * 100)
    return { id: entry.id, name, groupHp, widthPct, color: SEGMENT_COLORS[i % SEGMENT_COLORS.length] }
  })

  const remainder = hpBudget - allocatedHp
  const remainderPct = Math.min(100, Math.abs(remainder / hpBudget) * 100)
  const isOver = remainder < 0

  return (
    <div className="pcb-allocation-bar-wrap">
      <div className="pcb-allocation-heading">
        <GlossaryTerm term="allocation">Allocation</GlossaryTerm>
      </div>
      <div className="pcb-allocation-bar">
        {segments.map((s) => (
          <div
            key={s.id}
            className="pcb-allocation-segment"
            style={{ width: `${s.widthPct}%`, background: s.color }}
            title={`${s.name}: ${s.groupHp} HP`}
          >
            {s.widthPct > 8 ? `${s.name} (${s.groupHp})` : ''}
          </div>
        ))}
        {remainder !== 0 && (
          <div
            className={`pcb-allocation-segment pcb-allocation-segment--${isOver ? 'over' : 'unallocated'}`}
            style={{ width: `${Math.min(remainderPct, 100)}%` }}
          >
            {isOver ? 'Over budget' : 'Unallocated'} ({Math.abs(remainder).toFixed(0)})
          </div>
        )}
      </div>
      <ul className="pcb-allocation-legend">
        {segments.map((s) => (
          <li key={s.id}>
            <span className="pcb-allocation-swatch" style={{ background: s.color }} aria-hidden="true" />
            {s.name}: {s.groupHp} HP
          </li>
        ))}
      </ul>
    </div>
  )
}
