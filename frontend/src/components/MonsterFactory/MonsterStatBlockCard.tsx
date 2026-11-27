import type { CombatStatBlock } from '../../types/monsterLibrary'
import { useInlineEdit } from '../../hooks/useInlineEdit'
import './EncounterOutput.css'

interface Props {
  statBlock: CombatStatBlock
  onRenameMonster?: (newName: string) => void
  onRenameDamageSource?: (sourceId: number, newName: string) => void
  onExport?: () => void
}

// ── Inline-editable text component ───────────────────────────────────────────

function EditableText({
  value,
  onSave,
  className,
}: {
  value: string
  onSave?: (v: string) => void
  className?: string
}) {
  const { editing, draft, setDraft, startEdit, commit, cancel } = useInlineEdit(
    value,
    onSave ?? (() => undefined),
  )

  if (!onSave) {
    return <span className={className}>{value}</span>
  }

  if (editing) {
    return (
      <input
        className="msb-edit-input"
        value={draft}
        autoFocus
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit() }
          if (e.key === 'Escape') cancel()
        }}
        onClick={(e) => e.stopPropagation()}
        aria-label="Rename"
      />
    )
  }

  return (
    <span
      className={`msb-editable${className ? ` ${className}` : ''}`}
      onClick={startEdit}
      title="Click to rename"
    >
      {value}
    </span>
  )
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function abilityMod(score: number): string {
  const m = Math.floor((score - 10) / 2)
  return m >= 0 ? `+${m}` : `${m}`
}

function sizeLabel(hp: number): string {
  if (hp < 36)  return 'Small'
  if (hp < 100) return 'Medium'
  if (hp < 200) return 'Large'
  return 'Huge'
}

const ABILITY_NAMES = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'] as const
type AbilityKey = 'str_score' | 'dex_score' | 'con_score' | 'int_score' | 'wis_score' | 'cha_score'
const ABILITY_KEYS: AbilityKey[] = [
  'str_score', 'dex_score', 'con_score', 'int_score', 'wis_score', 'cha_score',
]

// ── Component ─────────────────────────────────────────────────────────────────

export function MonsterStatBlockCard({ statBlock, onRenameMonster, onRenameDamageSource, onExport }: Props) {
  const size = sizeLabel(statBlock.hp)
  const hasResistSection = !!(
    statBlock.damage_resistances?.length || statBlock.damage_immunities?.length || statBlock.condition_immunities?.length
  )
  const hasLegendary = !!statBlock.legendary_actions?.length
  const hasLair = !!statBlock.lair_actions?.length

  const actionLines = statBlock.derived_actions_text
    ? statBlock.derived_actions_text.split('\n').filter(Boolean)
    : []
  const multiattackLine = actionLines.length > 0 && actionLines[0].startsWith('The ') ? actionLines[0] : null
  const actionParagraphs = multiattackLine ? actionLines.slice(1) : actionLines

  return (
    <article className="msb-card">
      {/* ── Section 1: Header ── */}
      <header className="msb-header">
        <div className="msb-name-row">
          <h3 className="msb-name">
            <EditableText value={statBlock.name} onSave={onRenameMonster} />
          </h3>
          {statBlock.is_boss && <span className="msb-badge msb-badge--boss">BOSS</span>}
          {statBlock.overrides_applied && (
            <span className="msb-badge msb-badge--tuned" title="One or more fields are overridden for this combat">
              Tuned for this combat
            </span>
          )}
          {onExport && (
            <button type="button" className="msb-badge"
              style={{ background: 'none', border: '1px solid var(--border)', cursor: 'pointer',
                       color: 'var(--accent)', fontSize: '0.65rem' }}
              onClick={onExport} title="Export to D&D Beyond">
              Export ↗
            </button>
          )}
        </div>
        <div className="msb-subtitle">{size} creature</div>
        <div className="msb-chips">
          <span className="msb-chip"><strong>HP</strong> {statBlock.hp}</span>
          <span className="msb-chip"><strong>AC</strong> {statBlock.ac}</span>
          <span className="msb-chip"><strong>Speed</strong> {statBlock.speed} ft.</span>
        </div>
      </header>

      <div className="msb-body">
        {/* ── Section 2: Ability Scores ── */}
        <div className="msb-ability-grid" role="table" aria-label="Ability scores">
          {ABILITY_NAMES.map((name, i) => {
            const score = statBlock[ABILITY_KEYS[i]]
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

        {/* ── Section 3: Combat Stats ── */}
        <div className="msb-combat-stats">
          <span className="msb-combat-stat"><strong>Attack Bonus</strong> +{statBlock.attack_bonus}</span>
          <span className="msb-combat-stat"><strong>Save DC</strong> {statBlock.save_dc}</span>
          <span className="msb-combat-stat"><strong>Speed</strong> {statBlock.speed} ft.</span>
          <span className="msb-combat-stat">
            <strong>Damage/Round</strong>{' '}
            {statBlock.damage_per_round !== null ? statBlock.damage_per_round.toFixed(1) : 'No damage defined'}
          </span>
        </div>

        {/* ── Section 4: Resistances ── */}
        {hasResistSection && (
          <>
            <hr className="msb-divider" />
            <div className="msb-resist-section">
              {!!statBlock.damage_resistances?.length && (
                <div className="msb-resist-row">
                  <span className="msb-resist-label">Damage Resistances. </span>
                  {statBlock.damage_resistances.join(', ')}
                </div>
              )}
              {!!statBlock.damage_immunities?.length && (
                <div className="msb-resist-row">
                  <span className="msb-resist-label">Damage Immunities. </span>
                  {statBlock.damage_immunities.join(', ')}
                </div>
              )}
              {!!statBlock.condition_immunities?.length && (
                <div className="msb-resist-row">
                  <span className="msb-resist-label">Condition Immunities. </span>
                  {statBlock.condition_immunities.join(', ')}
                </div>
              )}
            </div>
          </>
        )}

        {/* ── Section 5: Actions (derived from damage sources + primary turn) ── */}
        <hr className="msb-divider" />
        <div>
          <div className="msb-section-heading">Actions</div>
          {multiattackLine && <p className="msb-multiattack">{multiattackLine}</p>}
          {actionParagraphs.length === 0 && <p className="msb-action-desc">No actions.</p>}
          {actionParagraphs.map((line, i) => {
            const source = statBlock.damage_sources[i]
            const dotIdx = line.indexOf('.')
            const lineName = dotIdx >= 0 ? line.slice(0, dotIdx) : line
            const lineDesc = dotIdx >= 0 ? line.slice(dotIdx + 1).trim() : ''
            return (
              <div key={source?.id ?? i} className="msb-action">
                <div className="msb-action-header">
                  <span className="msb-action-name">
                    <EditableText
                      value={lineName}
                      onSave={onRenameDamageSource && source
                        ? (v) => onRenameDamageSource(source.id, v)
                        : undefined}
                    />
                    .
                  </span>
                </div>
                <p className="msb-action-desc">{lineDesc}</p>
              </div>
            )
          })}
        </div>

        {/* ── Section 6: Legendary Actions ── */}
        {hasLegendary && (
          <>
            <hr className="msb-divider" />
            <div>
              <div className="msb-section-heading">Legendary Actions</div>
              <p className="msb-legendary-intro">
                The {statBlock.name} can take {statBlock.legendary_action_count} legendary
                action{statBlock.legendary_action_count !== 1 ? 's' : ''}, choosing from the options
                below. Only one legendary action option can be used at a time, and only at the end
                of another creature's turn.
              </p>
              {statBlock.legendary_actions!.map((action, i) => (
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

        {/* ── Section 7: Lair Actions ── */}
        {hasLair && (
          <>
            <hr className="msb-divider" />
            <div>
              <div className="msb-section-heading">Lair Actions</div>
              <p className="msb-legendary-intro">
                On initiative count 20 (losing initiative ties), the {statBlock.name}{' '}
                can take a lair action.
              </p>
              <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
                {statBlock.lair_actions!.map((action, i) => (
                  <li key={i} className="msb-action-desc" style={{ marginBottom: '0.3rem' }}>
                    <strong>{action.name}.</strong> {action.description}
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}

        {/* ── Section 8: Notes ── */}
        {statBlock.notes && (
          <>
            <hr className="msb-divider" />
            <div>
              <div className="msb-section-heading">Notes</div>
              <p className="msb-action-desc">{statBlock.notes}</p>
            </div>
          </>
        )}
      </div>
    </article>
  )
}
