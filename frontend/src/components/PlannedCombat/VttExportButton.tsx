import { useState } from 'react'
import { exportVttJson, exportVttZip } from '../../hooks/usePlannedCombat'
import './PlannedCombat.css'

/** Downloads a planned combat as a VTT-ready payload -- JSON alone, or a
 * .zip bundling the same JSON with an images/ folder (Combat Planner rework
 * Task 5.3). Party data is never included; the DM's own combat notes are
 * only included when "Include my DM notes" is checked. */
export function VttExportButton({ encounterId, combatName }: { encounterId: string; combatName: string }) {
  const [open, setOpen] = useState(false)
  const [includeNotes, setIncludeNotes] = useState(false)
  const [downloading, setDownloading] = useState<'json' | 'zip' | null>(null)

  async function handleDownload(kind: 'json' | 'zip') {
    setDownloading(kind)
    try {
      if (kind === 'json') await exportVttJson(encounterId, combatName, includeNotes)
      else await exportVttZip(encounterId, combatName, includeNotes)
    } finally {
      setDownloading(null)
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-ghost" onClick={() => setOpen(true)}>
        Export for VTT
      </button>
    )
  }

  return (
    <div className="pcb-vtt-export">
      <label className="pcb-vtt-export-notes">
        <input
          type="checkbox"
          checked={includeNotes}
          onChange={(e) => setIncludeNotes(e.target.checked)}
        />
        Include my DM notes
      </label>
      <button
        type="button"
        className="btn-ghost"
        disabled={downloading !== null}
        onClick={() => void handleDownload('json')}
      >
        {downloading === 'json' ? 'Downloading…' : 'Download JSON'}
      </button>
      <button
        type="button"
        className="btn-ghost"
        disabled={downloading !== null}
        onClick={() => void handleDownload('zip')}
      >
        {downloading === 'zip' ? 'Downloading…' : 'Download .zip (with images)'}
      </button>
      <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Close</button>
    </div>
  )
}
