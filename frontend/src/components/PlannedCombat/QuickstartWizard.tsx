import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import apiClient from '../../api/client'
import { useCampaignId } from '../../context/CampaignContext'
import { usePartySummary } from '../../hooks/useCombatStats'
import { useEncounterTemplates, useProfilePresets } from '../../hooks/useMonsterFactory'
import { useCreatePlannedCombat, useQuickstart } from '../../hooks/usePlannedCombat'
import type { DraftPlannedCombat } from '../../types/plannedCombat'
import type { PartySnapshot } from '../../lib/combatBudget'
import { SlotNameCombobox } from './SlotNameCombobox'
import './PlannedCombat.css'

type Step = 1 | 2 | 3 | 4 | 5

interface Props {
  gmProfileId: string | null
  onClose: () => void
}

function partySnapshotFromSummary(summary: { party_size: number; total_hp: number; lowest_hp: number; avg_ac: number; party_nova: number; party_sustained: number } | undefined): PartySnapshot {
  return {
    party_size: summary?.party_size ?? 1,
    total_hp: summary?.total_hp ?? 0,
    lowest_hp: summary?.lowest_hp ?? 0,
    avg_ac: summary?.avg_ac ?? 10,
    avg_attack_bonus: null,
    party_nova: summary?.party_nova ?? 0,
    party_sustained: summary?.party_sustained ?? 0,
  }
}

/** Template -> preset -> party -> names -> preview, matching the five-step
 * prompt exactly (Combat Planner rework Task 4.8). Never runs on its own --
 * only ever opened by an explicit "Quickstart" action. */
export function QuickstartWizard({ gmProfileId, onClose }: Props) {
  const navigate = useNavigate()
  const campaignId = useCampaignId()
  const { data: templates = [] } = useEncounterTemplates()
  const { data: presets = [] } = useProfilePresets(gmProfileId)
  const { data: partySummary } = usePartySummary(campaignId)
  const quickstart = useQuickstart()
  const createCombat = useCreatePlannedCombat()

  const [step, setStep] = useState<Step>(1)
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [presetId, setPresetId] = useState<string | null>(null)
  const [party, setParty] = useState<PartySnapshot>(() => partySnapshotFromSummary(partySummary))
  const [partyEdited, setPartyEdited] = useState(false)
  const [draft, setDraft] = useState<DraftPlannedCombat | null>(null)
  const [error, setError] = useState<string | null>(null)

  // The party summary query resolves after mount, and the DM hasn't had a
  // chance to edit anything yet at that point, so sync it in once it lands.
  useEffect(() => {
    if (partySummary && !partyEdited) setParty(partySnapshotFromSummary(partySummary))
  }, [partySummary, partyEdited])

  function setPartyField(field: keyof PartySnapshot, value: number | null) {
    setParty((prev) => ({ ...prev, [field]: value }))
    setPartyEdited(true)
  }

  async function goToNames() {
    if (!templateId || !presetId || !gmProfileId) return
    setError(null)
    try {
      const result = await quickstart.mutateAsync({
        template_id: templateId, campaign_id: campaignId, gm_profile_id: gmProfileId,
        preset_id: presetId, party_override: partyEdited ? party : null,
      })
      setDraft(result)
      setStep(4)
    } catch {
      setError('Could not build a draft from these choices. Check the party has usable data.')
    }
  }

  function setSlotLabel(slotId: string, label: string) {
    setDraft((prev) => prev && { ...prev, slots: prev.slots.map((s) => (s.slot_id === slotId ? { ...s, label } : s)) })
  }

  async function handleCreate() {
    if (!draft) return
    setError(null)
    try {
      const created = await createCombat.mutateAsync({
        draft, name: draft.template_name, gm_profile_id: gmProfileId, campaign_id: campaignId,
        preset_id: presetId,
      })
      // The create-from-draft path re-snapshots the party from the campaign,
      // which would silently discard the wizard's own party edits -- reapply
      // them so the created combat matches what Preview showed. A plain
      // apiClient call rather than useUpdatePlannedCombat(id), since the id
      // is only known after this await and hooks can't be created with it.
      if (partyEdited) {
        await apiClient.put(`/monster-factory/encounters/${created.id}`, {
          party_size: party.party_size, party_total_hp: party.total_hp, party_lowest_hp: party.lowest_hp,
          party_avg_ac: party.avg_ac, party_avg_attack_bonus: party.avg_attack_bonus,
          party_nova_damage: party.party_nova, party_sustained_damage: party.party_sustained,
        })
      }
      onClose()
      navigate(`/planned-combats/${created.id}`)
    } catch {
      setError('Could not create the planned combat.')
    }
  }

  const selectedTemplate = templates.find((t) => t.id === templateId) ?? null
  const selectedPreset = presets.find((p) => p.id === presetId) ?? null

  return (
    <div className="pcb-modal-overlay" onClick={onClose}>
      <div className="pcb-modal pcb-wizard-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pcb-modal-header">
          <h2>Quickstart</h2>
          <button type="button" className="pcb-modal-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <p className="pcb-hint">
          The wizard only drafts a starting point -- nothing is created until you confirm on the last
          step, and everything it suggests can be edited afterward.
        </p>

        {step === 1 && (
          <section>
            <h3>1. Template</h3>
            <div className="pcb-template-grid">
              {templates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`pcb-template-card${templateId === t.id ? ' pcb-template-card--selected' : ''}`}
                  onClick={() => setTemplateId(t.id)}
                >
                  <strong>{t.name}</strong>
                  {t.description && <p>{t.description}</p>}
                  <ul>
                    {(t.slots ?? []).map((s) => (
                      <li key={s.id}>
                        {s.default_count}× {s.label ?? s.combat_role.name}
                        {s.hp_share_pct !== null ? ` — ${s.hp_share_pct}% HP` : ''}
                      </li>
                    ))}
                  </ul>
                </button>
              ))}
            </div>
            <div className="pcb-modal-footer">
              <button type="button" className="btn-primary" disabled={!templateId} onClick={() => setStep(2)}>
                Next
              </button>
            </div>
          </section>
        )}

        {step === 2 && (
          <section>
            <h3>2. Preset</h3>
            <div className="pcb-template-grid">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`pcb-template-card${presetId === p.id ? ' pcb-template-card--selected' : ''}`}
                  onClick={() => setPresetId(p.id)}
                >
                  <strong>{p.name}</strong>
                  <p>
                    Nova {p.nova_rounds} / Sustained {p.sustained_rounds} / TPK {p.tpk_rounds} rounds
                  </p>
                </button>
              ))}
            </div>
            <div className="pcb-modal-footer">
              <button type="button" className="btn-ghost" onClick={() => setStep(1)}>Back</button>
              <button type="button" className="btn-primary" disabled={!presetId} onClick={() => setStep(3)}>
                Next
              </button>
            </div>
          </section>
        )}

        {step === 3 && (
          <section>
            <h3>3. Party</h3>
            <p className="pcb-hint">Loaded from the campaign -- edit anything that doesn't look right.</p>
            <div className="pcb-quick-create-grid">
              <label htmlFor="qw-party-size">Party size
                <input id="qw-party-size" className="input" type="number" min={1} value={party.party_size}
                  onChange={(e) => setPartyField('party_size', Number(e.target.value))} />
              </label>
              <label htmlFor="qw-total-hp">Total HP
                <input id="qw-total-hp" className="input" type="number" min={0} value={party.total_hp}
                  onChange={(e) => setPartyField('total_hp', Number(e.target.value))} />
              </label>
              <label htmlFor="qw-lowest-hp">Lowest HP
                <input id="qw-lowest-hp" className="input" type="number" min={0} value={party.lowest_hp}
                  onChange={(e) => setPartyField('lowest_hp', Number(e.target.value))} />
              </label>
              <label htmlFor="qw-avg-ac">Avg AC
                <input id="qw-avg-ac" className="input" type="number" min={0} value={party.avg_ac}
                  onChange={(e) => setPartyField('avg_ac', Number(e.target.value))} />
              </label>
              <label htmlFor="qw-nova">Nova damage
                <input id="qw-nova" className="input" type="number" min={0} value={party.party_nova}
                  onChange={(e) => setPartyField('party_nova', Number(e.target.value))} />
              </label>
              <label htmlFor="qw-sustained">Sustained damage
                <input id="qw-sustained" className="input" type="number" min={0} value={party.party_sustained}
                  onChange={(e) => setPartyField('party_sustained', Number(e.target.value))} />
              </label>
            </div>
            {error && <div className="status-text error">{error}</div>}
            <div className="pcb-modal-footer">
              <button type="button" className="btn-ghost" onClick={() => setStep(2)}>Back</button>
              <button type="button" className="btn-primary" disabled={quickstart.isPending} onClick={goToNames}>
                {quickstart.isPending ? 'Building draft…' : 'Next'}
              </button>
            </div>
          </section>
        )}

        {step === 4 && draft && (
          <section>
            <h3>4. Names (optional)</h3>
            <div className="pcb-names-list">
              {draft.slots.map((s) => (
                <div key={s.slot_id} className="pcb-names-row">
                  <span>{s.combat_role_name}</span>
                  <SlotNameCombobox value={s.label} gmProfileId={gmProfileId} onChange={(v) => setSlotLabel(s.slot_id, v)} />
                </div>
              ))}
            </div>
            <div className="pcb-modal-footer">
              <button type="button" className="btn-ghost" onClick={() => setStep(3)}>Back</button>
              <button type="button" className="btn-primary" onClick={() => setStep(5)}>Next</button>
            </div>
          </section>
        )}

        {step === 5 && draft && (
          <section>
            <h3>5. Preview</h3>
            <p>
              Budget {draft.hp_budget.toFixed(0)} HP, draft allocates {draft.achieved_total_hp.toFixed(0)} HP
              ({draft.hp_share_total_pct.toFixed(0)}%).
            </p>
            <p>
              Damage budget {draft.damage_budget_per_round.toFixed(1)}/round, draft allocates{' '}
              {draft.achieved_total_damage_per_round.toFixed(1)}/round ({draft.damage_share_total_pct.toFixed(0)}%).
            </p>
            <ul className="pcb-preview-slots">
              {draft.slots.map((s) => (
                <li key={s.slot_id}>
                  {s.count}× {s.label} -- {s.hp_each} HP each, {s.damage_per_round_each.toFixed(1)} dmg/round each
                </li>
              ))}
            </ul>
            {draft.warnings.length > 0 && (
              <ul className="pcb-preview-warnings">
                {draft.warnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            )}
            <p className="pcb-hint">
              This is only a starting point -- everything here can be edited, reallocated, or removed once
              the combat is created.
            </p>
            {error && <div className="status-text error">{error}</div>}
            <div className="pcb-modal-footer">
              <button type="button" className="btn-ghost" onClick={() => setStep(4)}>Back</button>
              <button type="button" className="btn-primary" disabled={createCombat.isPending} onClick={handleCreate}>
                {createCombat.isPending ? 'Creating…' : 'Create planned combat'}
              </button>
            </div>
          </section>
        )}

        <p className="pcb-hint pcb-wizard-selection">
          {selectedTemplate && `Template: ${selectedTemplate.name}`}
          {selectedPreset && ` · Preset: ${selectedPreset.name}`}
        </p>
      </div>
    </div>
  )
}
