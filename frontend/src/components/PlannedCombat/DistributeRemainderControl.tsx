import { useState } from 'react'
import { useDistributeRemainder } from '../../hooks/usePlannedCombat'
import { getEncounterTally } from './encounterTally'
import './PlannedCombat.css'

export function DistributeRemainderControl({ encounterId, hpBudget }: { encounterId: string; hpBudget: number }) {
  const [mode, setMode] = useState<'proportional' | 'equal'>('proportional')
  const [residual, setResidual] = useState<number | null>(null)
  const distribute = useDistributeRemainder(encounterId)

  async function handleApply() {
    const updated = await distribute.mutateAsync({ mode })
    const { tally } = getEncounterTally(updated)
    setResidual(hpBudget - tally.adjusted.allocated_hp)
  }

  return (
    <div className="pcb-distribute-row">
      <label htmlFor="pcb-distribute-mode">Distribute remainder</label>
      <select
        id="pcb-distribute-mode"
        className="input"
        value={mode}
        onChange={(e) => setMode(e.target.value as 'proportional' | 'equal')}
      >
        <option value="proportional">Proportional</option>
        <option value="equal">Equal</option>
      </select>
      <button type="button" className="btn-ghost" onClick={handleApply} disabled={distribute.isPending}>
        {distribute.isPending ? 'Applying…' : 'Apply'}
      </button>
      {residual !== null && (
        <span className="pcb-hint">Residual after applying: {residual.toFixed(1)} HP</span>
      )}
    </div>
  )
}
