import { useState } from 'react'
import { useNameSuggestions } from '../../hooks/usePlannedCombat'
import './PlannedCombat.css'

export function SlotNameCombobox({
  value, gmProfileId, onChange,
}: {
  value: string
  gmProfileId: string | null
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const { data: suggestions = [] } = useNameSuggestions('monster', value, gmProfileId)

  return (
    <div className="pcb-combobox">
      <input
        className="input"
        value={value}
        onChange={(e) => { onChange(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        autoComplete="off"
      />
      {open && suggestions.length > 0 && (
        <ul className="pcb-combobox-list" role="listbox">
          {suggestions.map((s) => (
            <li key={s.id}>
              <button type="button" className="pcb-combobox-option" onClick={() => { onChange(s.name); setOpen(false) }}>
                {s.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
