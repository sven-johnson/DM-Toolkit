/**
 * Full-screen modal that builds a planned combat in place (reusing the same
 * builder sub-components as PlannedCombatPage) and, on confirm, adds one
 * scene enemy row per entry -- replacing the old EncounterWizard-backed
 * "Create with Monster Factory" flow (Combat Planner rework Task 5.1).
 */
import { useEffect, useRef, useState } from 'react'
import { useDefaultGMProfile } from '../../hooks/useMonsterFactory'
import { useCreatePlannedCombat, usePlannedCombat, useUpdatePlannedCombat } from '../../hooks/usePlannedCombat'
import { useAddEnemy } from '../../hooks/useStorylines'
import { BudgetPanel } from '../PlannedCombat/BudgetPanel'
import { PartyStrip } from '../PlannedCombat/PartyStrip'
import { TallyStrip } from '../PlannedCombat/TallyStrip'
import { EntriesSection } from '../PlannedCombat/EntriesSection'
import { WarningsPanel } from '../PlannedCombat/WarningsPanel'
import '../../pages/PlannedCombatPage.css'
import './SceneMonsterFactoryModal.css'

interface Props {
  sceneId: string
  campaignId: string
  queryKey: unknown[]
  onClose: () => void
}

export function PlannedCombatBuilderModal({ sceneId, campaignId, queryKey, onClose }: Props) {
  const { data: defaultProfile } = useDefaultGMProfile()
  const createCombat = useCreatePlannedCombat()
  const addEnemy = useAddEnemy(queryKey)
  const creatingRef = useRef(false)

  const [combatId, setCombatId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // mutateAsync + plain useState rather than mutate()'s inline onSuccess --
  // see PlannedCombatPage.tsx for why this matters under StrictMode.
  useEffect(() => {
    if (creatingRef.current) return
    creatingRef.current = true
    createCombat
      .mutateAsync({ name: 'New Combat', campaign_id: campaignId, gm_profile_id: defaultProfile?.id ?? null })
      .then((created) => setCombatId(created.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const { data: encounter } = usePlannedCombat(combatId)
  const updateCombat = useUpdatePlannedCombat(combatId ?? '')

  const [name, setName] = useState('')
  const nameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (encounter) setName(encounter.name)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [encounter?.name])

  useEffect(() => () => {
    if (nameTimerRef.current) clearTimeout(nameTimerRef.current)
  }, [])

  function handleNameChange(value: string) {
    setName(value)
    if (nameTimerRef.current) clearTimeout(nameTimerRef.current)
    nameTimerRef.current = setTimeout(() => updateCombat.mutate({ name: value }), 600)
  }

  async function handleSaveAndAddToScene() {
    if (!encounter) return
    setSaving(true)
    try {
      for (const sem of encounter.encounter_monsters) {
        await addEnemy.mutateAsync({
          sceneId,
          name: sem.name_override ?? sem.monster_stat_block.name,
          quantity: sem.count,
          saved_encounter_monster_id: sem.id,
          attached_saved_encounter_id: encounter.id,
          attached_encounter_updated_at: encounter.updated_at,
        })
      }
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const gmProfileId = encounter?.gm_profile_id ?? defaultProfile?.id ?? null

  return (
    <div className="scmf-overlay">
      <div className="scmf-header">
        <h2 className="scmf-title">Create with Monster Factory</h2>
        <button type="button" className="scmf-close" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <div className="scmf-body">
        {!encounter ? (
          <div className="status-text">Loading…</div>
        ) : (
          <div className="pcb-page">
            <TallyStrip encounter={encounter} />

            <div className="page-header">
              <input
                className="input pcb-name-input"
                aria-label="Combat name"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
              />
              <button
                type="button"
                className="btn-primary"
                disabled={saving}
                onClick={() => void handleSaveAndAddToScene()}
              >
                {saving ? 'Adding…' : 'Save and add to scene'}
              </button>
            </div>

            <WarningsPanel encounter={encounter} />
            <PartyStrip encounter={encounter} />
            <BudgetPanel encounter={encounter} gmProfileId={gmProfileId} />
            <EntriesSection encounter={encounter} />
          </div>
        )}
      </div>
    </div>
  )
}
