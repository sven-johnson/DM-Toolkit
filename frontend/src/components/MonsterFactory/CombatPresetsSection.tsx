import { useEffect, useRef, useState } from 'react'
import {
  useCreateProfilePreset,
  useDeleteProfilePreset,
  useProfilePresets,
  useUpdateProfilePreset,
} from '../../hooks/useMonsterFactory'
import type { CombatDifficultyPreset, CombatDifficultyPresetInput } from '../../types/plannedCombat'
import './GMProfileModal.css'

function PresetRow({ profileId, preset }: { profileId: string; preset: CombatDifficultyPreset }) {
  const updatePreset = useUpdateProfilePreset(profileId)
  const deletePreset = useDeleteProfilePreset(profileId)

  function fieldValues() {
    return {
      name: preset.name, nova_rounds: preset.nova_rounds, sustained_rounds: preset.sustained_rounds,
      tpk_rounds: preset.tpk_rounds, target_player_hit_pct: preset.target_player_hit_pct,
      target_monster_hit_pct: preset.target_monster_hit_pct,
    }
  }

  const [fields, setFields] = useState(fieldValues)
  const pendingRef = useRef<Partial<CombatDifficultyPresetInput>>({})
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setFields(fieldValues())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    preset.name, preset.nova_rounds, preset.sustained_rounds, preset.tpk_rounds,
    preset.target_player_hit_pct, preset.target_monster_hit_pct,
  ])

  function save(patch: Partial<CombatDifficultyPresetInput>) {
    Object.assign(pendingRef.current, patch)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      const payload = pendingRef.current
      pendingRef.current = {}
      updatePreset.mutate({ presetId: preset.id, ...fields, ...payload })
    }, 600)
  }

  function setField<K extends keyof typeof fields>(key: K, value: (typeof fields)[K]) {
    setFields((prev) => ({ ...prev, [key]: value }))
    save({ [key]: value } as Partial<CombatDifficultyPresetInput>)
  }

  return (
    <div className="gpm-preset-row-edit">
      <input
        className="gpm-preset-name-input" value={fields.name}
        onChange={(e) => setField('name', e.target.value)}
        aria-label="Preset name"
      />
      <label>Nova
        <input type="number" min={0} step={0.1} value={fields.nova_rounds}
          onChange={(e) => setField('nova_rounds', Number(e.target.value))} aria-label={`Nova rounds for ${preset.name}`} />
      </label>
      <label>Sustained
        <input type="number" min={0} step={0.1} value={fields.sustained_rounds}
          onChange={(e) => setField('sustained_rounds', Number(e.target.value))} aria-label={`Sustained rounds for ${preset.name}`} />
      </label>
      <label>TPK
        <input type="number" min={0} step={0.1} value={fields.tpk_rounds}
          onChange={(e) => setField('tpk_rounds', Number(e.target.value))} aria-label={`TPK rounds for ${preset.name}`} />
      </label>
      <label>Player hit %
        <input type="number" min={5} max={95} value={fields.target_player_hit_pct}
          onChange={(e) => setField('target_player_hit_pct', Number(e.target.value))} aria-label={`Target player hit percent for ${preset.name}`} />
      </label>
      <label>Monster hit %
        <input type="number" min={5} max={95} value={fields.target_monster_hit_pct}
          onChange={(e) => setField('target_monster_hit_pct', Number(e.target.value))} aria-label={`Target monster hit percent for ${preset.name}`} />
      </label>
      <button type="button" className="gpm-icon-btn gpm-icon-btn--danger" title="Delete preset"
        onClick={() => deletePreset.mutate(preset.id)}>
        🗑
      </button>
    </div>
  )
}

/** CRUD for a GM profile's CombatDifficultyPreset rows (Easy/Medium/Hard/
 * Lethal + custom) -- the planned combat builder's budget preset selector
 * (Combat Planner rework Task 4.5) reads these; the backend has no
 * seeded-vs-custom distinction for presets, so all rows here are editable. */
export function CombatPresetsSection({ profileId }: { profileId: string }) {
  const { data: presets = [] } = useProfilePresets(profileId)
  const createPreset = useCreateProfilePreset(profileId)

  function handleAdd() {
    createPreset.mutate({
      name: 'New Preset', nova_rounds: 1.0, sustained_rounds: 2.0, tpk_rounds: 6.0,
      target_player_hit_pct: 55, target_monster_hit_pct: 60,
    })
  }

  return (
    <details className="gpm-section" open>
      <summary>Combat Presets</summary>
      <div className="gpm-section-body">
        {presets.map((p) => <PresetRow key={p.id} profileId={profileId} preset={p} />)}
        <button type="button" className="gpm-new-btn" onClick={handleAdd}>+ Add Preset</button>
      </div>
    </details>
  )
}
