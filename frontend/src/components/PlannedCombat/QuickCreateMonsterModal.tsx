import { useState } from 'react'
import { DamageSourceModal } from '../Characters/DamageSourceModal'
import { useCreateEncounterEntry } from '../../hooks/usePlannedCombat'
import {
  useCreateMonsterDamageSource,
  useCreateMonsterLineItem,
  useCreateMonsterTurn,
} from '../../hooks/useMonsterLibrary'
import type { DamageSourceCreate } from '../../types/monsterLibrary'
import './PlannedCombat.css'

interface Props {
  encounterId: string
  initialName: string
  onClose: () => void
}

/** "Create <name>" from the add-entry combobox: a basics form that creates
 * the entry + a combat-local monster atomically, then an optional damage
 * source step (reusing the shared DamageSourceModal) that also wires up a
 * primary Standard turn + line item so damage/round resolves immediately. */
export function QuickCreateMonsterModal({ encounterId, initialName, onClose }: Props) {
  const [step, setStep] = useState<'basics' | 'damage'>('basics')
  const [name, setName] = useState(initialName)
  const [hp, setHp] = useState(10)
  const [ac, setAc] = useState(13)
  const [attackBonus, setAttackBonus] = useState(3)
  const [monsterId, setMonsterId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const createEntry = useCreateEncounterEntry(encounterId)
  const createSource = useCreateMonsterDamageSource(monsterId ?? '')
  const createTurn = useCreateMonsterTurn(monsterId ?? '')
  const createLineItem = useCreateMonsterLineItem(monsterId ?? '')

  async function handleCreateBasics() {
    setError(null)
    try {
      const result = await createEntry.mutateAsync({
        inline_monster: { name, hp, ac, attack_bonus: attackBonus },
        count: 1,
      })
      const newMonsterId = result.entry?.monster_stat_block.id
      if (!newMonsterId) throw new Error('Monster was not created')
      setMonsterId(newMonsterId)
      setStep('damage')
    } catch {
      setError('Could not create the monster. Check the fields and try again.')
    }
  }

  async function handleSaveSource(body: DamageSourceCreate) {
    if (!monsterId) return
    const source = await createSource.mutateAsync(body)
    const turn = await createTurn.mutateAsync({ name: 'Standard', turn_type: 'standard', is_primary: true })
    await createLineItem.mutateAsync({ turnId: turn.id, damage_source_id: source.id, quantity: 1 })
    onClose()
  }

  if (step === 'damage') {
    return <DamageSourceModal source={null} onSave={handleSaveSource} onClose={onClose} />
  }

  return (
    <div className="pcb-modal-overlay" onClick={onClose}>
      <div className="pcb-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pcb-modal-header">
          <h2>Create Monster</h2>
          <button type="button" className="pcb-modal-close" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="pcb-quick-create-grid">
          <label htmlFor="qc-name">
            Name
            <input id="qc-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label htmlFor="qc-hp">
            HP
            <input
              id="qc-hp" className="input" type="number" min={1} value={hp}
              onChange={(e) => setHp(Number(e.target.value))}
            />
          </label>
          <label htmlFor="qc-ac">
            AC
            <input
              id="qc-ac" className="input" type="number" min={0} value={ac}
              onChange={(e) => setAc(Number(e.target.value))}
            />
          </label>
          <label htmlFor="qc-attack-bonus">
            Attack bonus
            <input
              id="qc-attack-bonus" className="input" type="number" value={attackBonus}
              onChange={(e) => setAttackBonus(Number(e.target.value))}
            />
          </label>
        </div>

        {error && <div className="status-text error">{error}</div>}

        <div className="pcb-modal-footer">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn-primary"
            disabled={!name.trim() || createEntry.isPending}
            onClick={handleCreateBasics}
          >
            {createEntry.isPending ? 'Creating…' : 'Create and add damage source'}
          </button>
        </div>
      </div>
    </div>
  )
}
