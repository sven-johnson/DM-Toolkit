import { useId, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useDefaultGMProfile } from '../../hooks/useMonsterFactory'
import { useCreateNameSuggestion, useNameSuggestions } from '../../hooks/usePlannedCombat'
import { formatDiceNotation, sourceAverage } from '../../lib/combatBudget'
import type { DamageSource, DamageSourceCreate } from '../../types/monsterLibrary'
import './DamageSourceModal.css'

const DIE_PRESETS = ['4', '6', '8', '10', '12', '20'] as const

interface FormValues {
  name: string
  saveAsSuggestion: boolean
  kind: string
  diceCount: number
  dieSizePreset: (typeof DIE_PRESETS)[number] | 'custom'
  customDieSize: number
  flatModifier: number
  damageType: string
  rangeText: string
  attackBonus: string
  saveDc: string
  saveAbility: string
  notes: string
  averageOverride: string
}

function sourceToFormValues(source: DamageSource | null): FormValues {
  if (!source) {
    return {
      name: '', saveAsSuggestion: false, kind: '', diceCount: 1, dieSizePreset: '6',
      customDieSize: 6, flatModifier: 0, damageType: '', rangeText: '', attackBonus: '',
      saveDc: '', saveAbility: '', notes: '', averageOverride: '',
    }
  }
  const presetMatch = DIE_PRESETS.find((d) => Number(d) === source.damage_die_size)
  return {
    name: source.name,
    saveAsSuggestion: false,
    kind: source.kind ?? '',
    diceCount: source.damage_dice_count,
    dieSizePreset: presetMatch ?? 'custom',
    customDieSize: source.damage_die_size,
    flatModifier: source.flat_modifier,
    damageType: source.damage_type ?? '',
    rangeText: source.range_text ?? '',
    attackBonus: source.attack_bonus !== null ? String(source.attack_bonus) : '',
    saveDc: source.save_dc !== null ? String(source.save_dc) : '',
    saveAbility: source.save_ability ?? '',
    notes: source.notes ?? '',
    averageOverride: source.average_override !== null ? String(source.average_override) : '',
  }
}

function toCreateBody(values: FormValues): DamageSourceCreate {
  const dieSize = values.dieSizePreset === 'custom' ? values.customDieSize : Number(values.dieSizePreset)
  return {
    name: values.name.trim(),
    kind: values.kind.trim() || null,
    damage_dice_count: values.diceCount,
    damage_die_size: dieSize,
    flat_modifier: values.flatModifier,
    average_override: values.averageOverride.trim() === '' ? null : Number(values.averageOverride),
    damage_type: values.damageType.trim() || null,
    range_text: values.rangeText.trim() || null,
    attack_bonus: values.attackBonus.trim() === '' ? null : Number(values.attackBonus),
    save_dc: values.saveDc.trim() === '' ? null : Number(values.saveDc),
    save_ability: values.saveAbility.trim() || null,
    notes: values.notes.trim() || null,
  }
}

interface NameComboboxProps {
  value: string
  onChange: (name: string) => void
  inputId: string
}

function NameCombobox({ value, onChange, inputId }: NameComboboxProps) {
  const [open, setOpen] = useState(false)
  const { data: suggestions = [] } = useNameSuggestions('damage_source', value)

  return (
    <div className="dsm-combobox">
      <input
        id={inputId}
        className="dsm-input"
        value={value}
        onChange={(e) => { onChange(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 100)}
        placeholder="e.g. Dagger, Fire Bolt"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open && suggestions.length > 0}
      />
      {open && suggestions.length > 0 && (
        <ul className="dsm-combobox-list" role="listbox">
          {suggestions.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className="dsm-combobox-option"
                onClick={() => { onChange(s.name); setOpen(false) }}
              >
                {s.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

interface Props {
  source: DamageSource | null
  onSave: (body: DamageSourceCreate) => Promise<void>
  onClose: () => void
}

export function DamageSourceModal({ source, onSave, onClose }: Props) {
  const [showMore, setShowMore] = useState(false)
  const nameId = useId()
  const { data: defaultProfile } = useDefaultGMProfile()
  const createSuggestion = useCreateNameSuggestion()

  const {
    register, handleSubmit, watch, setValue, setError, clearErrors, formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    defaultValues: sourceToFormValues(source),
  })

  const name = watch('name')
  const diceCount = watch('diceCount')
  const dieSizePreset = watch('dieSizePreset')
  const customDieSize = watch('customDieSize')
  const flatModifier = watch('flatModifier')
  const averageOverride = watch('averageOverride')

  const dieSize = dieSizePreset === 'custom' ? Number(customDieSize) || 1 : Number(dieSizePreset)
  const preview = useMemo(() => {
    const count = Number(diceCount) || 0
    const modifier = Number(flatModifier) || 0
    const override = averageOverride.trim() === '' ? null : Number(averageOverride)
    const notation = formatDiceNotation(count, dieSize, modifier)
    const average = sourceAverage(count, dieSize, modifier, override)
    return { notation, average, isOverridden: override !== null }
  }, [diceCount, dieSize, flatModifier, averageOverride])

  async function onSubmit(values: FormValues) {
    if (!values.name.trim()) {
      setError('name', { type: 'required', message: 'Name is required.' })
      return
    }
    const body = toCreateBody(values)
    await onSave(body)
    if (values.saveAsSuggestion && defaultProfile && values.name.trim()) {
      await createSuggestion.mutateAsync({
        kind: 'damage_source',
        name: values.name.trim(),
        gm_profile_id: defaultProfile.id,
      })
    }
    onClose()
  }

  return (
    <div className="dsm-overlay" onClick={onClose}>
      <div className="dsm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="dsm-header">
          <h2 className="dsm-title">{source ? 'Edit Damage Source' : 'Add Damage Source'}</h2>
          <button type="button" className="dsm-close" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <form className="dsm-body" onSubmit={(e) => void handleSubmit(onSubmit)(e)}>
          <div className="dsm-field">
            <label className="dsm-label" htmlFor={nameId}>Name *</label>
            <NameCombobox
              inputId={nameId}
              value={name}
              onChange={(v) => { setValue('name', v); clearErrors('name') }}
            />
            {errors.name && <span className="dsm-error">{errors.name.message}</span>}

            <div className="dsm-check-row">
              <input
                type="checkbox"
                id={`${nameId}-suggestion`}
                {...register('saveAsSuggestion')}
                disabled={!defaultProfile}
              />
              <label htmlFor={`${nameId}-suggestion`} className="dsm-check-label">
                Save as custom suggestion
                {!defaultProfile && ' (no GM profile available yet)'}
              </label>
            </div>
          </div>

          <div className="dsm-field">
            <label className="dsm-label" htmlFor={`${nameId}-kind`}>Kind</label>
            <input
              id={`${nameId}-kind`}
              className="dsm-input"
              list={`${nameId}-kind-options`}
              placeholder="weapon, spell, feature…"
              {...register('kind')}
            />
            <datalist id={`${nameId}-kind-options`}>
              <option value="weapon" />
              <option value="spell" />
              <option value="feature" />
            </datalist>
          </div>

          <div className="dsm-dice-grid">
            <div className="dsm-field">
              <label className="dsm-label" htmlFor={`${nameId}-count`}>Dice count</label>
              <input
                id={`${nameId}-count`}
                type="number"
                min={0}
                max={50}
                className="dsm-input"
                {...register('diceCount', { valueAsNumber: true, min: 0, max: 50 })}
              />
            </div>

            <div className="dsm-field">
              <label className="dsm-label" htmlFor={`${nameId}-die`}>Die size</label>
              <select id={`${nameId}-die`} className="dsm-select" {...register('dieSizePreset')}>
                {DIE_PRESETS.map((d) => <option key={d} value={d}>d{d}</option>)}
                <option value="custom">Custom</option>
              </select>
              {dieSizePreset === 'custom' && (
                <input
                  type="number"
                  min={1}
                  max={100}
                  className="dsm-input dsm-input--custom-die"
                  aria-label="Custom die size"
                  {...register('customDieSize', { valueAsNumber: true, min: 1, max: 100 })}
                />
              )}
            </div>

            <div className="dsm-field">
              <label className="dsm-label" htmlFor={`${nameId}-flat`}>Flat modifier</label>
              <input
                id={`${nameId}-flat`}
                type="number"
                className="dsm-input"
                {...register('flatModifier', { valueAsNumber: true })}
              />
            </div>
          </div>

          <div className="dsm-preview">
            {preview.notation} = <strong>{preview.average.toFixed(1)}</strong> average
            {preview.isOverridden && <span className="dsm-preview-note"> (using override)</span>}
          </div>

          <button
            type="button"
            className="dsm-more-toggle"
            onClick={() => setShowMore((p) => !p)}
            aria-expanded={showMore}
          >
            {showMore ? '▾' : '▸'} More options
          </button>

          {showMore && (
            <div className="dsm-more-grid">
              <div className="dsm-field">
                <label className="dsm-label" htmlFor={`${nameId}-damage-type`}>Damage type</label>
                <input id={`${nameId}-damage-type`} className="dsm-input" placeholder="slashing, fire…" {...register('damageType')} />
              </div>
              <div className="dsm-field">
                <label className="dsm-label" htmlFor={`${nameId}-range`}>Range</label>
                <input id={`${nameId}-range`} className="dsm-input" placeholder="reach 5 ft., 60 ft." {...register('rangeText')} />
              </div>
              <div className="dsm-field">
                <label className="dsm-label" htmlFor={`${nameId}-attack-bonus`}>Attack bonus</label>
                <input id={`${nameId}-attack-bonus`} type="number" className="dsm-input" {...register('attackBonus')} />
              </div>
              <div className="dsm-field">
                <label className="dsm-label" htmlFor={`${nameId}-save-dc`}>Save DC</label>
                <input id={`${nameId}-save-dc`} type="number" className="dsm-input" {...register('saveDc')} />
              </div>
              <div className="dsm-field">
                <label className="dsm-label" htmlFor={`${nameId}-save-ability`}>Save ability</label>
                <input id={`${nameId}-save-ability`} className="dsm-input" placeholder="Dexterity…" {...register('saveAbility')} />
              </div>
              <div className="dsm-field dsm-field--full">
                <label className="dsm-label" htmlFor={`${nameId}-notes`}>Notes</label>
                <input id={`${nameId}-notes`} className="dsm-input" {...register('notes')} />
              </div>
              <div className="dsm-field dsm-field--full">
                <label className="dsm-label" htmlFor={`${nameId}-override`}>Average override</label>
                <input id={`${nameId}-override`} type="number" step="0.1" className="dsm-input" {...register('averageOverride')} />
                <span className="dsm-helper-text">Use only for oddities. Prefer adding a second source.</span>
              </div>
            </div>
          )}

          <div className="dsm-actions">
            <button type="button" className="dsm-cancel-btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="dsm-save-btn" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
