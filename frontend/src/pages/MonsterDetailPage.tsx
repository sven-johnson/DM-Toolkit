import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  useDeleteMonster,
  useDuplicateMonster,
  useMonsterLibraryDetail,
  useSaveMonsterToLibrary,
} from '../hooks/useMonsterLibrary'
import '../components/MonsterFactory/EncounterOutput.css'
import './MonsterDetailPage.css'

const ABILITY_NAMES = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'] as const
type AbilityKey = 'str_score' | 'dex_score' | 'con_score' | 'int_score' | 'wis_score' | 'cha_score'
const ABILITY_KEYS: AbilityKey[] = ['str_score', 'dex_score', 'con_score', 'int_score', 'wis_score', 'cha_score']

function abilityMod(score: number): string {
  const m = Math.floor((score - 10) / 2)
  return m >= 0 ? `+${m}` : `${m}`
}

interface UsageEntry { encounter_id: string; name: string }

function extractUsage(err: unknown): UsageEntry[] | null {
  if (err && typeof err === 'object' && 'response' in err) {
    const response = (err as { response?: { data?: { usage?: UsageEntry[] } } }).response
    if (response?.data?.usage) return response.data.usage
  }
  return null
}

export function MonsterDetailPage() {
  const { monsterId } = useParams<{ monsterId: string }>()
  const navigate = useNavigate()

  const { data: monster, isLoading } = useMonsterLibraryDetail(monsterId ?? null)
  const deleteMonster = useDeleteMonster()
  const duplicateMonster = useDuplicateMonster()
  const saveToLibrary = useSaveMonsterToLibrary()

  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [deleteUsage, setDeleteUsage] = useState<UsageEntry[] | null>(null)
  const [imageOpen, setImageOpen] = useState(false)

  if (isLoading) return <div className="status-text">Loading…</div>
  if (!monster) return <div className="status-text">Monster not found.</div>

  function handleDelete() {
    deleteMonster.mutate(monster!.id, {
      onSuccess: () => navigate('/monsters'),
      onError: (err) => {
        const usage = extractUsage(err)
        setDeleteUsage(usage ?? [])
        setDeleteConfirm(false)
      },
    })
  }

  function handleDuplicate() {
    duplicateMonster.mutate(monster!.id, {
      onSuccess: (copy) => navigate(`/monsters/${copy.id}`),
    })
  }

  const actionLines = monster.derived_actions_text
    ? monster.derived_actions_text.split('\n').filter(Boolean)
    : []
  const multiattackLine = actionLines.length > 0 && actionLines[0].startsWith('The ') ? actionLines[0] : null
  const actionParagraphs = multiattackLine ? actionLines.slice(1) : actionLines

  return (
    <div className="page">
      <div className="page-header" style={{ alignItems: 'flex-start', gap: '0.5rem', flexWrap: 'wrap' }}>
        <Link to="/monsters" className="nav-link" style={{ fontSize: '0.875rem', marginTop: '0.3rem' }}>
          ← Monsters
        </Link>
        <div style={{ flex: 1 }} />
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button className="btn-ghost" type="button" onClick={handleDuplicate} disabled={duplicateMonster.isPending}>
            {duplicateMonster.isPending ? 'Duplicating…' : 'Duplicate'}
          </button>
          {!monster.is_saved_template && (
            <button
              className="btn-ghost"
              type="button"
              onClick={() => saveToLibrary.mutate(monster.id)}
              disabled={saveToLibrary.isPending}
            >
              {saveToLibrary.isPending ? 'Saving…' : 'Save to Library'}
            </button>
          )}
          <Link to={`/monsters/${monster.id}/edit`} className="btn-ghost">
            Edit
          </Link>
          {deleteConfirm ? (
            <>
              <span style={{ fontSize: '0.875rem', color: 'var(--text-muted)', alignSelf: 'center' }}>Delete?</span>
              <button className="btn-icon btn-danger" type="button" onClick={handleDelete} disabled={deleteMonster.isPending}>
                Yes
              </button>
              <button className="btn-icon" type="button" onClick={() => setDeleteConfirm(false)}>
                No
              </button>
            </>
          ) : (
            <button
              className="btn-icon btn-danger"
              type="button"
              onClick={() => { setDeleteConfirm(true); setDeleteUsage(null) }}
              title="Delete monster"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {deleteUsage !== null && (
        <p className="status-text error" style={{ textAlign: 'left' }}>
          {deleteUsage.length > 0
            ? `Can't delete — used by: ${deleteUsage.map((u) => u.name).join(', ')}.`
            : "Can't delete this monster right now."}
        </p>
      )}

      <div className="mdp-layout">
        <article className="msb-card">
          <header className="msb-header">
            <div className="msb-name-row">
              <h3 className="msb-name">{monster.name}</h3>
              {monster.is_boss && <span className="msb-badge msb-badge--boss">BOSS</span>}
              {!monster.is_saved_template && <span className="msb-badge msb-badge--count">Local</span>}
            </div>
            {monster.tags.length > 0 && (
              <div className="msb-chips">
                {monster.tags.map((t) => (
                  <span key={t} className="msb-chip">{t}</span>
                ))}
              </div>
            )}
            <div className="msb-chips">
              <span className="msb-chip"><strong>HP</strong> {monster.hp}</span>
              <span className="msb-chip"><strong>AC</strong> {monster.ac}</span>
              <span className="msb-chip"><strong>Speed</strong> {monster.speed} ft.</span>
            </div>
          </header>

          <div className="msb-body">
            <div className="msb-ability-grid" role="table" aria-label="Ability scores">
              {ABILITY_NAMES.map((name, i) => {
                const score = monster[ABILITY_KEYS[i]]
                return (
                  <div key={name} className="msb-ability-cell" role="cell">
                    <span className="msb-ability-name">{name}</span>
                    <span className="msb-ability-score">{score}</span>
                    <span className="msb-ability-mod">({abilityMod(score)})</span>
                  </div>
                )
              })}
            </div>

            <hr className="msb-divider" />

            <div className="msb-combat-stats">
              <span className="msb-combat-stat"><strong>Attack Bonus</strong> +{monster.attack_bonus}</span>
              <span className="msb-combat-stat"><strong>Save DC</strong> {monster.save_dc}</span>
              <span className="msb-combat-stat"><strong>Speed</strong> {monster.speed} ft.</span>
              <span className="msb-combat-stat">
                <strong>Damage/Round</strong>{' '}
                {monster.damage_per_round !== null ? monster.damage_per_round.toFixed(1) : 'No damage defined'}
              </span>
            </div>

            {(monster.damage_resistances?.length || monster.damage_immunities?.length || monster.condition_immunities?.length) ? (
              <>
                <hr className="msb-divider" />
                <div className="msb-resist-section">
                  {!!monster.damage_resistances?.length && (
                    <div className="msb-resist-row">
                      <span className="msb-resist-label">Damage Resistances. </span>
                      {monster.damage_resistances.join(', ')}
                    </div>
                  )}
                  {!!monster.damage_immunities?.length && (
                    <div className="msb-resist-row">
                      <span className="msb-resist-label">Damage Immunities. </span>
                      {monster.damage_immunities.join(', ')}
                    </div>
                  )}
                  {!!monster.condition_immunities?.length && (
                    <div className="msb-resist-row">
                      <span className="msb-resist-label">Condition Immunities. </span>
                      {monster.condition_immunities.join(', ')}
                    </div>
                  )}
                </div>
              </>
            ) : null}

            <hr className="msb-divider" />
            <div>
              <div className="msb-section-heading">Actions</div>
              {multiattackLine && <p className="msb-multiattack">{multiattackLine}</p>}
              {actionParagraphs.length === 0 && <p className="msb-action-desc">No actions defined yet.</p>}
              {actionParagraphs.map((line, i) => (
                <p key={i} className="msb-action-desc">{line}</p>
              ))}
            </div>

            {monster.has_legendary_actions && monster.legendary_actions && (
              <>
                <hr className="msb-divider" />
                <div>
                  <div className="msb-section-heading">Legendary Actions</div>
                  {monster.legendary_actions.map((action, i) => (
                    <div key={i} className="msb-action">
                      <div className="msb-action-header">
                        <span className="msb-action-name">{action.name}.</span>
                      </div>
                      <p className="msb-action-desc">{action.description}</p>
                    </div>
                  ))}
                </div>
              </>
            )}

            {monster.has_lair_actions && monster.lair_actions && (
              <>
                <hr className="msb-divider" />
                <div>
                  <div className="msb-section-heading">Lair Actions</div>
                  {monster.lair_actions.map((action, i) => (
                    <div key={i} className="msb-action">
                      <div className="msb-action-header">
                        <span className="msb-action-name">{action.name}.</span>
                      </div>
                      <p className="msb-action-desc">{action.description}</p>
                    </div>
                  ))}
                </div>
              </>
            )}

            {monster.notes && (
              <>
                <hr className="msb-divider" />
                <div>
                  <div className="msb-section-heading">Notes</div>
                  <p className="msb-action-desc">{monster.notes}</p>
                </div>
              </>
            )}
          </div>
        </article>

        {monster.image_url && (
          <div className="mdp-image-col">
            <img
              src={monster.image_url}
              alt={monster.name}
              className="mdp-image-thumb"
              onClick={() => setImageOpen(true)}
              onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
            />
            {imageOpen && (
              <div className="wiki-image-modal-overlay" onClick={() => setImageOpen(false)}>
                <img
                  src={monster.image_url}
                  alt={monster.name}
                  className="wiki-image-modal-img"
                  onClick={(e) => e.stopPropagation()}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
