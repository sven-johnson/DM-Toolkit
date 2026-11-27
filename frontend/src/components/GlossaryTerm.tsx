import { useId, useState } from 'react'
import { GLOSSARY, type GlossaryTermKey } from '../lib/glossary'
import './GlossaryTerm.css'

/** Wraps a budget term with a hover/focus tooltip using the Glossary's own
 * wording (Combat Planner rework Task 7.1). Keyboard-focusable (not a bare
 * `title` attribute, which never shows on focus) so the tooltip is reachable
 * without a mouse. */
export function GlossaryTerm({ term, children }: { term: GlossaryTermKey; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const tooltipId = useId()

  return (
    <span
      className="glossary-term"
      tabIndex={0}
      aria-describedby={open ? tooltipId : undefined}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      {open && (
        <span role="tooltip" id={tooltipId} className="glossary-tooltip">
          {GLOSSARY[term]}
        </span>
      )}
    </span>
  )
}
