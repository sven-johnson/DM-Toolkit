import { useState } from 'react'
import { useSaveAsTemplate } from '../../hooks/usePlannedCombat'
import './PlannedCombat.css'

/** Captures this combat's current entries as a reusable, editable custom
 * template (Combat Planner rework Task 4.8). */
export function SaveAsTemplateButton({ encounterId }: { encounterId: string }) {
  const saveAsTemplate = useSaveAsTemplate(encounterId)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [saved, setSaved] = useState(false)

  async function handleSave() {
    if (!name.trim()) return
    await saveAsTemplate.mutateAsync({ name: name.trim() })
    setSaved(true)
    setTimeout(() => { setOpen(false); setSaved(false); setName('') }, 1200)
  }

  if (!open) {
    return (
      <button type="button" className="btn-ghost" onClick={() => setOpen(true)}>
        Save as template
      </button>
    )
  }

  return (
    <div className="pcb-save-template">
      {saved ? (
        <span>Saved as "{name}".</span>
      ) : (
        <>
          <input
            className="input"
            placeholder="Template name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Template name"
          />
          <button type="button" className="btn-primary" disabled={!name.trim() || saveAsTemplate.isPending} onClick={handleSave}>
            {saveAsTemplate.isPending ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
        </>
      )}
    </div>
  )
}
