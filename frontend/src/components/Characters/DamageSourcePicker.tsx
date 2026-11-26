import { useMemo, useRef, useState } from 'react'
import type { DamageSource } from '../../types/monsterLibrary'
import './DamageSourcePicker.css'

interface Props {
  sources: DamageSource[]
  onPick: (source: DamageSource) => void
}

/** A "+ Add damage source" trigger that opens a small searchable popover of
 * the owner's damage sources. Picking one is reported via onPick -- the
 * caller decides whether that increments an existing row or creates one. */
export function DamageSourcePicker({ sources, onPick }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const wrapRef = useRef<HTMLDivElement>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return sources
    return sources.filter((s) => s.name.toLowerCase().includes(q))
  }, [sources, query])

  function handlePick(source: DamageSource) {
    onPick(source)
    setOpen(false)
    setQuery('')
  }

  return (
    <div className="dsk-wrap" ref={wrapRef}>
      <button
        type="button"
        className="dsk-trigger-btn"
        onClick={() => setOpen((p) => !p)}
        disabled={sources.length === 0}
        title={sources.length === 0 ? 'No damage sources yet -- add one in the Damage Sources tab' : undefined}
      >
        + Add damage source
      </button>

      {open && (
        <div className="dsk-popover" onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false)
        }}>
          <input
            className="dsk-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sources…"
            autoFocus
            aria-label="Search damage sources"
          />
          <div className="dsk-list" role="listbox">
            {filtered.length === 0 && <div className="dsk-empty">No matches.</div>}
            {filtered.map((source) => (
              <button
                key={source.id}
                type="button"
                className="dsk-item"
                onClick={() => handlePick(source)}
              >
                <span className="dsk-item-name">{source.name}</span>
                <span className="dsk-item-dice">{source.dice_notation}</span>
                <span className="dsk-item-avg">{source.average_damage.toFixed(1)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
