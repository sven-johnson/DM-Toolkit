/**
 * Modal for attaching a planned combat to a scene.
 * Lets the DM search for a planned combat, then auto-populates scene enemies
 * with the correct saved_encounter_monster_id links plus an "attached from"
 * snapshot used to detect later changes (Combat Planner rework Task 5.1).
 */
import { useState } from 'react'
import { usePlannedCombats, usePlannedCombat } from '../../hooks/usePlannedCombat'
import { useAddEnemy } from '../../hooks/useStorylines'
import './SceneMonsterFactoryModal.css'

interface Props {
  sceneId: string
  campaignId?: string
  queryKey: unknown[]
  onClose: () => void
}

export function AttachPlannedCombatModal({ sceneId, campaignId, queryKey, onClose }: Props) {
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [adding, setAdding]         = useState(false)

  const { data: pagedData, isLoading } = usePlannedCombats({
    page: 1,
    per_page: 50,
    campaign_id: campaignId,
    name: search.trim() || undefined,
  })
  const { data: selectedEncounter }   = usePlannedCombat(selectedId)
  const addEnemy = useAddEnemy(queryKey)

  async function handleConfirm() {
    if (!selectedEncounter) return
    setAdding(true)
    try {
      for (const sem of selectedEncounter.encounter_monsters) {
        await addEnemy.mutateAsync({
          sceneId,
          name: sem.name_override ?? sem.monster_stat_block.name,
          quantity: sem.count,
          saved_encounter_monster_id: sem.id,
          attached_saved_encounter_id: selectedEncounter.id,
          attached_encounter_updated_at: selectedEncounter.updated_at,
        })
      }
      onClose()
    } finally {
      setAdding(false)
    }
  }

  return (
    <div className="aem-overlay" onClick={onClose}>
      <div className="aem-modal" onClick={(e) => e.stopPropagation()}>
        <div className="aem-header">
          <h2 className="aem-title">Attach Planned Combat</h2>
          <button type="button" className="aem-close" onClick={onClose} aria-label="Close">✕</button>
        </div>

        {!selectedId && (
          <div className="aem-search-row">
            <input
              className="input aem-search"
              placeholder="Search planned combats…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoFocus
            />
          </div>
        )}

        {isLoading && <p className="aem-empty">Loading…</p>}
        {!isLoading && (!pagedData || pagedData.items.length === 0) && (
          <p className="aem-empty">No planned combats found.</p>
        )}

        {!isLoading && pagedData && pagedData.items.length > 0 && !selectedId && (
          <div className="aem-list">
            {pagedData.items.map((enc) => (
              <div
                key={enc.id}
                className="aem-row"
                onClick={() => setSelectedId(enc.id)}
              >
                <span className="aem-enc-name">{enc.name}</span>
                <span className="aem-enc-meta">
                  {enc.difficulty} · {enc.total_monster_count} monsters
                </span>
              </div>
            ))}
          </div>
        )}

        {selectedId && (
          <div className="aem-confirm">
            {!selectedEncounter ? (
              <p className="aem-confirm-text">Loading encounter…</p>
            ) : (
              <>
                <p className="aem-confirm-text">
                  Add <strong>{selectedEncounter.encounter_monsters.length}</strong> enemy
                  {selectedEncounter.encounter_monsters.length !== 1 ? ' rows' : ' row'} from{' '}
                  <strong>{selectedEncounter.name}</strong> to this scene?
                </p>
                <div className="aem-confirm-btns">
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setSelectedId(null)}
                    disabled={adding}
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => void handleConfirm()}
                    disabled={adding}
                  >
                    {adding ? 'Adding…' : 'Add Enemies'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
