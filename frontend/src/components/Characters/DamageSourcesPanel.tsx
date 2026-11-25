import { useState } from 'react'
import {
  useCharacterDamageSources,
  useCharacterDamageSourceUsage,
  useCreateCharacterDamageSource,
  useDeleteCharacterDamageSource,
  useDuplicateCharacterDamageSource,
  useUpdateCharacterDamageSource,
} from '../../hooks/useCombatStats'
import type { DamageSource, DamageSourceCreate } from '../../types/monsterLibrary'
import { DamageSourceModal } from './DamageSourceModal'
import './DamageSourcesPanel.css'

interface Props {
  characterId: string
}

interface RowProps {
  characterId: string
  source: DamageSource
  onEdit: (source: DamageSource) => void
}

function DamageSourceRow({ characterId, source, onEdit }: RowProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const { data: usage } = useCharacterDamageSourceUsage(characterId, source.id)
  const deleteSource = useDeleteCharacterDamageSource(characterId)
  const duplicateSource = useDuplicateCharacterDamageSource(characterId)

  const usageCount = usage?.turns.length ?? 0

  function handleConfirmDelete(removeFromTurns: boolean) {
    deleteSource.mutate({ sourceId: source.id, removeFromTurns })
    setConfirmingDelete(false)
  }

  return (
    <>
      <div className="dsp-row">
        <span className="dsp-cell dsp-cell--name">{source.name}</span>
        <span className="dsp-cell dsp-cell--dice">{source.dice_notation}</span>
        <span className="dsp-cell dsp-cell--avg">{source.average_damage.toFixed(1)}</span>
        <span className="dsp-cell dsp-cell--kind">
          {source.kind && <span className="dsp-tag">{source.kind}</span>}
        </span>
        <span className="dsp-cell dsp-cell--bonus">
          {source.attack_bonus !== null && (
            <span className="dsp-tag dsp-tag--bonus">
              {source.attack_bonus >= 0 ? `+${source.attack_bonus}` : source.attack_bonus}
            </span>
          )}
        </span>
        <span className="dsp-cell dsp-cell--usage">
          {usageCount === 0 ? 'Unused' : `${usageCount} turn${usageCount === 1 ? '' : 's'}`}
        </span>
        <span className="dsp-cell dsp-cell--actions">
          <button type="button" className="dsp-action-btn" onClick={() => onEdit(source)}>
            Edit
          </button>
          <button
            type="button"
            className="dsp-action-btn"
            onClick={() => duplicateSource.mutate(source.id)}
            disabled={duplicateSource.isPending}
          >
            Duplicate
          </button>
          <button
            type="button"
            className="dsp-action-btn dsp-action-btn--danger"
            onClick={() => setConfirmingDelete(true)}
          >
            Delete
          </button>
        </span>
      </div>

      {confirmingDelete && (
        <div className="dsp-confirm" role="alertdialog" aria-label={`Delete ${source.name}`}>
          {usageCount > 0 ? (
            <>
              <p className="dsp-confirm-text">
                &ldquo;{source.name}&rdquo; is used in {usageCount} turn{usageCount === 1 ? '' : 's'}:{' '}
                {usage!.turns.map((t) => t.turn_name).join(', ')}.
              </p>
              <div className="dsp-confirm-actions">
                <button type="button" className="dsp-cancel-btn" onClick={() => setConfirmingDelete(false)}>
                  Cancel
                </button>
                <button type="button" className="dsp-danger-btn" onClick={() => handleConfirmDelete(true)}>
                  Remove from those turns and delete
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="dsp-confirm-text">Delete &ldquo;{source.name}&rdquo;?</p>
              <div className="dsp-confirm-actions">
                <button type="button" className="dsp-cancel-btn" onClick={() => setConfirmingDelete(false)}>
                  Cancel
                </button>
                <button type="button" className="dsp-danger-btn" onClick={() => handleConfirmDelete(false)}>
                  Delete
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  )
}

export function DamageSourcesPanel({ characterId }: Props) {
  const { data: sources = [], isLoading } = useCharacterDamageSources(characterId)
  const createSource = useCreateCharacterDamageSource(characterId)
  const updateSource = useUpdateCharacterDamageSource(characterId)
  const [modalState, setModalState] = useState<
    { mode: 'create' } | { mode: 'edit'; source: DamageSource } | null
  >(null)

  if (isLoading) return <p className="dsp-loading">Loading damage sources…</p>

  async function handleSave(body: DamageSourceCreate) {
    if (modalState?.mode === 'edit') {
      await updateSource.mutateAsync({ sourceId: modalState.source.id, ...body })
    } else {
      await createSource.mutateAsync(body)
    }
  }

  return (
    <div className="dsp-root">
      {sources.length === 0 && (
        <div className="dsp-empty">
          <div className="dsp-empty-title">No damage sources yet.</div>
          <div className="dsp-empty-sub">
            Damage sources are reusable attacks and abilities you can add to any turn.
          </div>
        </div>
      )}

      {sources.length > 0 && (
        <div className="dsp-list">
          <div className="dsp-list-header">
            <span className="dsp-cell dsp-cell--name">Name</span>
            <span className="dsp-cell dsp-cell--dice">Dice</span>
            <span className="dsp-cell dsp-cell--avg">Avg</span>
            <span className="dsp-cell dsp-cell--kind">Kind</span>
            <span className="dsp-cell dsp-cell--bonus">Atk</span>
            <span className="dsp-cell dsp-cell--usage">Usage</span>
            <span className="dsp-cell dsp-cell--actions" />
          </div>
          {sources.map((source) => (
            <DamageSourceRow
              key={source.id}
              characterId={characterId}
              source={source}
              onEdit={(s) => setModalState({ mode: 'edit', source: s })}
            />
          ))}
        </div>
      )}

      <button type="button" className="dsp-add-btn" onClick={() => setModalState({ mode: 'create' })}>
        + Add damage source
      </button>

      {modalState && (
        <DamageSourceModal
          source={modalState.mode === 'edit' ? modalState.source : null}
          onSave={handleSave}
          onClose={() => setModalState(null)}
        />
      )}
    </div>
  )
}
