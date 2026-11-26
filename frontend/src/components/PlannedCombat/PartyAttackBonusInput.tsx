import { useRef, useState } from 'react'
import { useUpdatePlannedCombat } from '../../hooks/usePlannedCombat'
import './PlannedCombat.css'

/** Shown when the party's average attack bonus is unknown -- needed for the
 * monster-AC hit-chance tools (Combat Planner rework Task 4.7). */
export function PartyAttackBonusInput({ encounterId }: { encounterId: string }) {
  const updateCombat = useUpdatePlannedCombat(encounterId)
  const [value, setValue] = useState(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function onChange(next: number) {
    setValue(next)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => updateCombat.mutate({ party_avg_attack_bonus: next }), 600)
  }

  return (
    <div className="pcb-hint pcb-party-attack-bonus">
      <label htmlFor="pcb-party-attack-bonus">
        Party average attack bonus is unknown.
        <input
          id="pcb-party-attack-bonus"
          className="input pcb-entry-input"
          type="number"
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </label>
      <span className="pcb-formula">
        Normally derived as the average attack bonus across sustained-round damage sources -- enter it
        manually if that's unknown too.
      </span>
    </div>
  )
}
