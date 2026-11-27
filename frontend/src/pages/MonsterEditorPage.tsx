import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useCombatRoles, useCreatureArchetypes } from '../hooks/useMonsterFactory'
import {
  useCreateMonster,
  useMonsterLibraryDetail,
  useUpdateMonster,
  useUploadMonsterImage,
} from '../hooks/useMonsterLibrary'
import { useNameSuggestions } from '../hooks/usePlannedCombat'
import { MonsterDamageSourcesPanel } from '../components/MonsterFactory/MonsterDamageSourcesPanel'
import { MonsterTurnEditor } from '../components/MonsterFactory/MonsterTurnEditor'
import { GlossaryTerm } from '../components/GlossaryTerm'
import type { MonsterActionText } from '../types/monsterLibrary'
import './MonsterEditorPage.css'

interface AbilityField {
  key: 'str_score' | 'dex_score' | 'con_score' | 'int_score' | 'wis_score' | 'cha_score'
  label: string
}

const ABILITY_FIELDS: AbilityField[] = [
  { key: 'str_score', label: 'STR' },
  { key: 'dex_score', label: 'DEX' },
  { key: 'con_score', label: 'CON' },
  { key: 'int_score', label: 'INT' },
  { key: 'wis_score', label: 'WIS' },
  { key: 'cha_score', label: 'CHA' },
]

function ActionTextList({
  title,
  actions,
  onChange,
}: {
  title: string
  actions: MonsterActionText[]
  onChange: (next: MonsterActionText[]) => void
}) {
  function updateRow(i: number, patch: Partial<MonsterActionText>) {
    onChange(actions.map((a, idx) => (idx === i ? { ...a, ...patch } : a)))
  }
  function removeRow(i: number) {
    onChange(actions.filter((_, idx) => idx !== i))
  }
  function addRow() {
    onChange([...actions, { name: '', description: '' }])
  }

  return (
    <div className="me-field">
      <label className="me-label">{title}</label>
      {actions.map((a, i) => (
        <div key={i} className="me-action-row">
          <input
            className="input"
            style={{ flex: '0 0 160px' }}
            placeholder="Name"
            value={a.name}
            onChange={(e) => updateRow(i, { name: e.target.value })}
          />
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Description"
            value={a.description}
            onChange={(e) => updateRow(i, { description: e.target.value })}
          />
          <button type="button" className="btn-icon btn-danger" onClick={() => removeRow(i)} title="Remove">
            ✕
          </button>
        </div>
      ))}
      <button type="button" className="btn-ghost" style={{ fontSize: '0.8rem', alignSelf: 'flex-start' }} onClick={addRow}>
        + Add {title.toLowerCase()}
      </button>
    </div>
  )
}

export function MonsterEditorPage() {
  const { monsterId } = useParams<{ monsterId?: string }>()
  const isEditing = monsterId !== undefined
  const navigate = useNavigate()

  const { data: monster, isLoading } = useMonsterLibraryDetail(monsterId ?? null)
  const { data: creatureArchetypes = [] } = useCreatureArchetypes()
  const { data: combatRoles = [] } = useCombatRoles()

  const createMonster = useCreateMonster()
  const updateMonster = useUpdateMonster(monsterId ?? '')
  const uploadImage = useUploadMonsterImage(monsterId ?? '')

  const [name, setName] = useState('')
  const [tagsInput, setTagsInput] = useState('')
  const [creatureArchetypeId, setCreatureArchetypeId] = useState('')
  const [combatRoleId, setCombatRoleId] = useState('')
  const [isBoss, setIsBoss] = useState(false)
  const [levelTier, setLevelTier] = useState(1)
  const [hp, setHp] = useState(10)
  const [ac, setAc] = useState(10)
  const [attackBonus, setAttackBonus] = useState(0)
  const [saveDc, setSaveDc] = useState(10)
  const [speed, setSpeed] = useState(30)
  const [abilityScores, setAbilityScores] = useState<Record<AbilityField['key'], number>>({
    str_score: 10, dex_score: 10, con_score: 10, int_score: 10, wis_score: 10, cha_score: 10,
  })
  const [legendaryActions, setLegendaryActions] = useState<MonsterActionText[]>([])
  const [lairActions, setLairActions] = useState<MonsterActionText[]>([])
  const [notes, setNotes] = useState('')
  const [imageError, setImageError] = useState<string | null>(null)
  const [nameSuggestOpen, setNameSuggestOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const { data: nameSuggestions = [] } = useNameSuggestions('monster', name)

  useEffect(() => {
    if (monster) {
      setName(monster.name)
      setTagsInput(monster.tags.join(', '))
      setCreatureArchetypeId(monster.creature_archetype_id ?? '')
      setCombatRoleId(monster.combat_role_archetype_id ?? '')
      setIsBoss(monster.is_boss)
      setLevelTier(monster.level_tier)
      setHp(monster.hp)
      setAc(monster.ac)
      setAttackBonus(monster.attack_bonus)
      setSaveDc(monster.save_dc)
      setSpeed(monster.speed)
      setAbilityScores({
        str_score: monster.str_score, dex_score: monster.dex_score, con_score: monster.con_score,
        int_score: monster.int_score, wis_score: monster.wis_score, cha_score: monster.cha_score,
      })
      setLegendaryActions(monster.legendary_actions ?? [])
      setLairActions(monster.lair_actions ?? [])
      setNotes(monster.notes ?? '')
    }
  }, [monster])

  function buildTags(): string[] {
    return tagsInput.split(',').map((t) => t.trim()).filter(Boolean)
  }

  async function handleImageFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setImageError(null)
    try {
      await uploadImage.mutateAsync(file)
    } catch {
      setImageError('Upload failed — check the file type and try again.')
    }
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault()
    const payload = {
      name: name.trim(),
      creature_archetype_id: creatureArchetypeId || null,
      combat_role_archetype_id: combatRoleId || null,
      is_boss: isBoss,
      level_tier: levelTier,
      hp, ac, attack_bonus: attackBonus,
      save_dc: saveDc,
      speed,
      ...abilityScores,
      tags: buildTags(),
      notes: notes.trim() || null,
      legendary_actions: legendaryActions.filter((a) => a.name.trim() || a.description.trim()),
      lair_actions: lairActions.filter((a) => a.name.trim() || a.description.trim()),
    }
    if (isEditing && monsterId !== undefined) {
      updateMonster.mutate(payload, { onSuccess: () => navigate(`/monsters/${monsterId}`) })
    } else {
      createMonster.mutate(payload, { onSuccess: (created) => navigate(`/monsters/${created.id}/edit`) })
    }
  }

  if (isEditing && isLoading) return <div className="status-text">Loading…</div>

  const saving = createMonster.isPending || updateMonster.isPending

  return (
    <div className="page">
      <div className="page-header">
        <Link to={isEditing ? `/monsters/${monsterId}` : '/monsters'} className="nav-link" style={{ fontSize: '0.875rem' }}>
          ← {isEditing ? 'Monster' : 'Monsters'}
        </Link>
        <h1 style={{ margin: 0 }}>{isEditing ? 'Edit Monster' : 'New Monster'}</h1>
      </div>

      <form onSubmit={handleSave} style={{ maxWidth: 760 }}>
        {/* Basics */}
        <div className="me-field">
          <label className="me-label" htmlFor="monster-name">Name</label>
          <div className="me-combobox">
            <input
              id="monster-name"
              className="input"
              value={name}
              onChange={(e) => { setName(e.target.value); setNameSuggestOpen(true) }}
              onFocus={() => setNameSuggestOpen(true)}
              onBlur={() => setTimeout(() => setNameSuggestOpen(false), 100)}
              placeholder="e.g. Goblin, Dire Wolf"
              autoComplete="off"
              required
            />
            {nameSuggestOpen && nameSuggestions.length > 0 && (
              <ul className="me-combobox-list" role="listbox">
                {nameSuggestions.map((s) => (
                  <li key={s.id}>
                    <button type="button" className="me-combobox-option" onClick={() => { setName(s.name); setNameSuggestOpen(false) }}>
                      {s.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="me-field">
          <label className="me-label" htmlFor="monster-tags">Tags (comma-separated)</label>
          <input
            id="monster-tags"
            className="input"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="boss, fire-immune"
          />
        </div>

        {/* Image */}
        <div className="me-field">
          <label className="me-label">Image</label>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
            {monster?.image_url && (
              <img
                src={monster.image_url}
                alt=""
                style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--border)', flexShrink: 0 }}
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
              />
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              style={{ display: 'none' }}
              onChange={handleImageFileChange}
            />
            <button
              type="button"
              className="btn-ghost"
              style={{ fontSize: '0.875rem' }}
              onClick={() => fileInputRef.current?.click()}
              disabled={!isEditing || uploadImage.isPending}
              title={!isEditing ? 'Save the monster first to add an image' : undefined}
            >
              {uploadImage.isPending ? 'Uploading…' : monster?.image_url ? 'Replace Image' : 'Upload Image'}
            </button>
            {imageError && <span style={{ fontSize: '0.8rem', color: 'var(--danger)' }}>{imageError}</span>}
          </div>
          {!isEditing && (
            <span className="me-hint">Save the monster first to add an image.</span>
          )}
        </div>

        {/* Core stats */}
        <div className="me-grid-3">
          <div className="me-field">
            <label className="me-label" htmlFor="monster-hp">HP</label>
            <input id="monster-hp" className="input" type="number" min={1} value={hp} onChange={(e) => setHp(Number(e.target.value))} required />
          </div>
          <div className="me-field">
            <label className="me-label" htmlFor="monster-ac">AC</label>
            <input id="monster-ac" className="input" type="number" min={0} value={ac} onChange={(e) => setAc(Number(e.target.value))} required />
          </div>
          <div className="me-field">
            <label className="me-label" htmlFor="monster-attack-bonus">Attack Bonus</label>
            <input id="monster-attack-bonus" className="input" type="number" value={attackBonus} onChange={(e) => setAttackBonus(Number(e.target.value))} required />
          </div>
          <div className="me-field">
            <label className="me-label" htmlFor="monster-save-dc">Save DC</label>
            <input id="monster-save-dc" className="input" type="number" value={saveDc} onChange={(e) => setSaveDc(Number(e.target.value))} />
          </div>
          <div className="me-field">
            <label className="me-label" htmlFor="monster-speed">Speed (ft.)</label>
            <input id="monster-speed" className="input" type="number" min={0} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
          </div>
          <div className="me-field">
            <label className="me-label" htmlFor="monster-level-tier">Level Tier</label>
            <select id="monster-level-tier" className="input" value={levelTier} onChange={(e) => setLevelTier(Number(e.target.value))}>
              {[1, 2, 3, 4].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>

        <div className="me-field" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.5rem' }}>
          <input type="checkbox" id="is-boss" checked={isBoss} onChange={(e) => setIsBoss(e.target.checked)} />
          <label htmlFor="is-boss" style={{ fontSize: '0.875rem', color: 'var(--text-muted)', cursor: 'pointer' }}>
            Boss monster
          </label>
        </div>

        <div className="me-grid-2">
          <div className="me-field">
            <label className="me-label" htmlFor="monster-creature-archetype">Creature Archetype</label>
            <select id="monster-creature-archetype" className="input" value={creatureArchetypeId} onChange={(e) => setCreatureArchetypeId(e.target.value)}>
              <option value="">— none —</option>
              {creatureArchetypes.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div className="me-field">
            <label className="me-label" htmlFor="monster-combat-role">Combat Role</label>
            <select id="monster-combat-role" className="input" value={combatRoleId} onChange={(e) => setCombatRoleId(e.target.value)}>
              <option value="">— none —</option>
              {combatRoles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
        </div>

        {/* Ability scores */}
        <div className="me-field">
          <span className="me-label">Ability Scores</span>
          <div className="me-ability-grid">
            {ABILITY_FIELDS.map((f) => (
              <div key={f.key} className="me-ability-cell">
                <label className="me-ability-label" htmlFor={`monster-ability-${f.key}`}>{f.label}</label>
                <input
                  id={`monster-ability-${f.key}`}
                  className="input"
                  type="number"
                  min={1}
                  max={30}
                  value={abilityScores[f.key]}
                  onChange={(e) => setAbilityScores((prev) => ({ ...prev, [f.key]: Number(e.target.value) }))}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Legendary / lair actions */}
        <ActionTextList title="Legendary Actions" actions={legendaryActions} onChange={setLegendaryActions} />
        <ActionTextList title="Lair Actions" actions={lairActions} onChange={setLairActions} />

        {/* Notes */}
        <div className="me-field">
          <label className="me-label" htmlFor="monster-notes">Notes</label>
          <textarea
            id="monster-notes"
            className="input me-notes-textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="DM notes…"
          />
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem', marginBottom: '1.5rem' }}>
          <button className="btn-primary" type="submit" disabled={saving || !name.trim()}>
            {saving ? 'Saving…' : isEditing ? 'Save Changes' : 'Create Monster'}
          </button>
          <Link to={isEditing ? `/monsters/${monsterId}` : '/monsters'} className="btn-ghost">
            Cancel
          </Link>
        </div>
      </form>

      {/* Damage sources + standard round — only once the monster has an id */}
      {isEditing && monsterId !== undefined ? (
        <div style={{ maxWidth: 760, display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div>
            <h2 className="me-section-title">
              <GlossaryTerm term="damage_source">Damage Sources</GlossaryTerm>
            </h2>
            <MonsterDamageSourcesPanel monsterId={monsterId} />
          </div>
          <div>
            <h2 className="me-section-title">
              <GlossaryTerm term="turn">Standard Round</GlossaryTerm>
            </h2>
            <MonsterTurnEditor monsterId={monsterId} />
          </div>
        </div>
      ) : (
        <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', maxWidth: 760 }}>
          Save the monster first to add damage sources and build its standard round.
        </p>
      )}
    </div>
  )
}
