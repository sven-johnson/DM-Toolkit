/**
 * Shows "Planned combat changed since attached" with a manual "Resync
 * enemies" button when the planned combat a group of scene enemies was
 * attached from has changed since (Combat Planner rework Task 5.1).
 * Never resyncs automatically.
 */
import { useState } from 'react'
import type { SceneEnemy } from '../../types'
import { usePlannedCombat } from '../../hooks/usePlannedCombat'
import { useAddEnemy, useDeleteEnemy } from '../../hooks/useStorylines'

interface Props {
  sceneId: string
  queryKey: unknown[]
  encounterId: string
  enemies: SceneEnemy[]
}

export function AttachedEncounterSyncCheck({ sceneId, queryKey, encounterId, enemies }: Props) {
  const { data: encounter } = usePlannedCombat(encounterId)
  const addEnemy = useAddEnemy(queryKey)
  const deleteEnemy = useDeleteEnemy(queryKey)
  const [resyncing, setResyncing] = useState(false)

  if (!encounter) return null

  const liveEncounter = encounter
  const snapshotUpdatedAt = enemies[0]?.attached_encounter_updated_at ?? null
  const stale = snapshotUpdatedAt !== liveEncounter.updated_at
  if (!stale) return null

  async function handleResync() {
    setResyncing(true)
    try {
      for (const enemy of enemies) {
        await deleteEnemy.mutateAsync({ sceneId, enemyId: enemy.id })
      }
      for (const sem of liveEncounter.encounter_monsters) {
        await addEnemy.mutateAsync({
          sceneId,
          name: sem.name_override ?? sem.monster_stat_block.name,
          quantity: sem.count,
          saved_encounter_monster_id: sem.id,
          attached_saved_encounter_id: liveEncounter.id,
          attached_encounter_updated_at: liveEncounter.updated_at,
        })
      }
    } finally {
      setResyncing(false)
    }
  }

  return (
    <div className="scene-resync-banner">
      <span>"{liveEncounter.name}" changed since it was attached.</span>
      <button
        type="button"
        className="btn-ghost btn-sm"
        disabled={resyncing}
        onClick={() => void handleResync()}
      >
        {resyncing ? 'Resyncing…' : 'Resync enemies'}
      </button>
    </div>
  )
}
