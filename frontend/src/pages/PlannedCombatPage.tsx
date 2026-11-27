import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useCampaignId } from '../context/CampaignContext'
import { useDefaultGMProfile } from '../hooks/useMonsterFactory'
import { useCreatePlannedCombat, usePlannedCombat, useUpdatePlannedCombat } from '../hooks/usePlannedCombat'
import { BudgetPanel } from '../components/PlannedCombat/BudgetPanel'
import { PartyStrip } from '../components/PlannedCombat/PartyStrip'
import { TallyStrip } from '../components/PlannedCombat/TallyStrip'
import { EntriesSection } from '../components/PlannedCombat/EntriesSection'
import { WarningsPanel } from '../components/PlannedCombat/WarningsPanel'
import { QuickstartWizard } from '../components/PlannedCombat/QuickstartWizard'
import { VttExportButton } from '../components/PlannedCombat/VttExportButton'
import { ThreatProfilePanel } from '../components/PlannedCombat/ThreatProfilePanel'
import { ShowMathPanel } from '../components/PlannedCombat/ShowMathPanel'
import './PlannedCombatPage.css'

export function PlannedCombatPage() {
  const { combatId } = useParams<{ combatId?: string }>()
  const navigate = useNavigate()
  const campaignId = useCampaignId()
  const { data: defaultProfile } = useDefaultGMProfile()
  const createCombat = useCreatePlannedCombat()
  const creatingRef = useRef(false)

  const isNew = combatId === undefined
  const [createdId, setCreatedId] = useState<string | null>(null)

  // mutateAsync + plain useState rather than mutate()'s inline onSuccess or
  // the mutation's own reactive `data` field -- under StrictMode's dev-only
  // double-invoke of mount effects, the mutation observer backing this
  // one-shot create gets torn down and resubscribed before the in-flight
  // request resolves, and neither the per-call onSuccess callback nor the
  // observer's own `data`/`status` ever update once that happens, even
  // though the request itself succeeds. Plain component state doesn't go
  // through that subscription machinery, so it isn't affected.
  useEffect(() => {
    if (!isNew || creatingRef.current) return
    creatingRef.current = true
    createCombat
      .mutateAsync({ name: 'New Combat', campaign_id: campaignId, gm_profile_id: defaultProfile?.id ?? null })
      .then((created) => setCreatedId(created.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew])

  useEffect(() => {
    if (createdId) navigate(`/planned-combats/${createdId}`, { replace: true })
  }, [createdId, navigate])

  const { data: encounter, isLoading, isError } = usePlannedCombat(combatId ?? null)
  const updateCombat = useUpdatePlannedCombat(combatId ?? '')

  const [name, setName] = useState(encounter?.name ?? '')
  const nameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (encounter) setName(encounter.name)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [encounter?.name])

  useEffect(() => () => {
    if (nameTimerRef.current) clearTimeout(nameTimerRef.current)
  }, [])

  function handleNameChange(value: string) {
    setName(value)
    if (nameTimerRef.current) clearTimeout(nameTimerRef.current)
    nameTimerRef.current = setTimeout(() => updateCombat.mutate({ name: value }), 600)
  }

  const [wizardOpen, setWizardOpen] = useState(false)

  if (isNew || isLoading) {
    return (
      <div className="page">
        <div className="status-text">Loading…</div>
      </div>
    )
  }

  if (isError || !encounter) {
    return (
      <div className="page">
        <div className="status-text error">Combat not found.</div>
      </div>
    )
  }

  return (
    <div className="page pcb-page">
      <TallyStrip encounter={encounter} />

      <div className="page-header">
        <input
          className="input pcb-name-input"
          aria-label="Combat name"
          value={name}
          onChange={(e) => handleNameChange(e.target.value)}
        />
        <button type="button" className="btn-ghost" onClick={() => setWizardOpen(true)}>
          Quickstart
        </button>
        <VttExportButton encounterId={encounter.id} combatName={encounter.name} />
      </div>

      {wizardOpen && (
        <QuickstartWizard
          gmProfileId={encounter.gm_profile_id ?? defaultProfile?.id ?? null}
          onClose={() => setWizardOpen(false)}
        />
      )}

      <WarningsPanel encounter={encounter} />

      <PartyStrip encounter={encounter} />
      <BudgetPanel encounter={encounter} gmProfileId={encounter.gm_profile_id ?? defaultProfile?.id ?? null} />
      <ShowMathPanel encounter={encounter} gmProfileId={encounter.gm_profile_id ?? defaultProfile?.id ?? null} />

      <EntriesSection encounter={encounter} />

      <ThreatProfilePanel encounter={encounter} />
    </div>
  )
}
