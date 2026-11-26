import { useState } from 'react'
import { useMonsterLibraryList } from '../../hooks/useMonsterLibrary'
import { useCreateEncounterEntry } from '../../hooks/usePlannedCombat'
import { QuickCreateMonsterModal } from './QuickCreateMonsterModal'
import './PlannedCombat.css'

export function AddEntryRow({ encounterId }: { encounterId: string }) {
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const createEntry = useCreateEncounterEntry(encounterId)

  const { data } = useMonsterLibraryList({ q: search || undefined, per_page: 8 })
  const results = data?.items ?? []

  async function addLibraryMonster(monsterId: string) {
    await createEntry.mutateAsync({ monster_stat_block_id: monsterId, count: 1 })
    setSearch('')
    setOpen(false)
  }

  return (
    <div className="pcb-add-entry-row">
      <div className="pcb-combobox">
        <input
          id="pcb-add-entry"
          className="input"
          placeholder="Add a monster…"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          autoComplete="off"
        />
        {open && (
          <ul className="pcb-combobox-list" role="listbox">
            {results.map((m) => (
              <li key={m.id}>
                <button type="button" className="pcb-combobox-option" onClick={() => addLibraryMonster(m.id)}>
                  {m.image_url ? (
                    <img src={m.image_url} alt="" className="pcb-combobox-thumb" />
                  ) : (
                    <span className="pcb-combobox-thumb pcb-combobox-thumb--placeholder" aria-hidden="true">🐉</span>
                  )}
                  <span>{m.name}</span>
                  <span className="pcb-combobox-stats">HP {m.hp} · AC {m.ac}</span>
                </button>
              </li>
            ))}
            {search.trim() && (
              <li>
                <button
                  type="button"
                  className="pcb-combobox-option pcb-combobox-option--create"
                  onClick={() => { setCreating(true); setOpen(false) }}
                >
                  + Create "{search.trim()}"
                </button>
              </li>
            )}
          </ul>
        )}
      </div>

      {creating && (
        <QuickCreateMonsterModal
          encounterId={encounterId}
          initialName={search.trim()}
          onClose={() => { setCreating(false); setSearch('') }}
        />
      )}
    </div>
  )
}
