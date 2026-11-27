import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { shareToHpEach } from '../../lib/combatBudget'
import type { PerEntryTally } from '../../lib/combatBudget'
import {
  useDeleteEncounterEntry,
  useEntryStatBlock,
  useExportEntryDnDBeyond,
  useForkEncounterEntry,
  useUpdateEncounterEntry,
} from '../../hooks/usePlannedCombat'
import { useUpdateMonsterDamageSource } from '../../hooks/useMonsterLibrary'
import type { EncounterEntryUpdateInput, ResolvedMonster, SavedEncounterMonster } from '../../types/plannedCombat'
import type { DnDBeyondExport } from '../../types/monsterFactory'
import { HitChanceCell } from './HitChanceCell'
import { MonsterStatBlockCard } from '../MonsterFactory/MonsterStatBlockCard'
import { DnDBeyondExportModal } from '../MonsterFactory/DnDBeyondExportModal'
import '../MonsterFactory/SceneMonsterFactoryModal.css'

interface Props {
  encounterId: string
  entry: SavedEncounterMonster
  resolved: ResolvedMonster | undefined
  perEntryTally: PerEntryTally | undefined
  hpBudget: number
  ruleSystemId: number | null
  partyAvgAttackBonus: number | null
  partyAvgAc: number
  targetPlayerHitPct: number
  targetMonsterHitPct: number
}

export function EntryRow({
  encounterId, entry, resolved, perEntryTally, hpBudget, ruleSystemId,
  partyAvgAttackBonus, partyAvgAc, targetPlayerHitPct, targetMonsterHitPct,
}: Props) {
  const updateEntry = useUpdateEncounterEntry(encounterId)
  const deleteEntry = useDeleteEncounterEntry(encounterId)
  const forkEntry = useForkEncounterEntry(encounterId)

  const [statBlockOpen, setStatBlockOpen] = useState(false)
  const [sbExportData, setSbExportData] = useState<DnDBeyondExport | null>(null)
  const { data: statBlock, refetch: refetchStatBlock } = useEntryStatBlock(encounterId, statBlockOpen ? entry.id : null)
  const updateDamageSource = useUpdateMonsterDamageSource(statBlock?.id ?? '')
  const exportEntryMutation = useExportEntryDnDBeyond(encounterId)

  function handleRenameMonster(newName: string) {
    updateEntry.mutate({ entryId: entry.id, name_override: newName }, { onSuccess: () => void refetchStatBlock() })
  }

  function handleRenameDamageSource(sourceId: number, newName: string) {
    updateDamageSource.mutate({ sourceId, name: newName }, { onSuccess: () => void refetchStatBlock() })
  }

  const resolvedHpEach = resolved ? Number(resolved.hp_each.value) : 0
  const resolvedAc = resolved ? Number(resolved.ac.value) : 0
  const resolvedAttackBonus = resolved ? Number(resolved.attack_bonus.value) : 0
  const sharePct = perEntryTally?.hp_share_pct ?? 0

  function fieldValues() {
    return {
      count: entry.count, hpEach: resolvedHpEach, share: sharePct, notes: entry.notes ?? '',
      ac: resolvedAc, attackBonus: resolvedAttackBonus,
    }
  }

  const [fields, setFields] = useState(fieldValues)
  const { count, hpEach, share, notes, ac, attackBonus } = fields

  const pendingRef = useRef<Partial<EncounterEntryUpdateInput>>({})
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setFields(fieldValues())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.count, resolvedHpEach, sharePct, entry.notes, resolvedAc, resolvedAttackBonus])

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current)
  }, [])

  function scheduleSave(patch: Partial<EncounterEntryUpdateInput>) {
    Object.assign(pendingRef.current, patch)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      const payload = pendingRef.current
      pendingRef.current = {}
      updateEntry.mutate({ entryId: entry.id, ...payload })
    }, 600)
  }

  function onCountChange(value: number) {
    setFields((prev) => ({ ...prev, count: value }))
    scheduleSave({ count: value })
  }

  function onHpEachChange(value: number) {
    setFields((prev) => ({ ...prev, hpEach: value }))
    scheduleSave({ hp_each: value })
  }

  function onShareChange(value: number) {
    const computed = shareToHpEach(value, count, hpBudget)
    setFields((prev) => ({ ...prev, share: value, hpEach: computed }))
    scheduleSave({ hp_each: computed })
  }

  function onNotesChange(value: string) {
    setFields((prev) => ({ ...prev, notes: value }))
    scheduleSave({ notes: value })
  }

  function onAcChange(value: number) {
    setFields((prev) => ({ ...prev, ac: value }))
    scheduleSave({ ac_override: value })
  }

  function onAttackBonusChange(value: number) {
    setFields((prev) => ({ ...prev, attackBonus: value }))
    scheduleSave({ attack_bonus_override: value })
  }

  function onLockToggle(checked: boolean) {
    updateEntry.mutate({ entryId: entry.id, hp_locked: checked })
  }

  const monster = entry.monster_stat_block
  const name = resolved?.name.value ?? monster.name
  const groupHp = perEntryTally?.group_hp ?? count * hpEach
  const groupDamage = perEntryTally?.group_damage ?? null
  const damagePerHp = perEntryTally?.damage_per_hp ?? null

  return (
    <>
    <tr className="pcb-entry-row">
      <td className="pcb-entry-name-cell">
        <span>{name}</span>
        <div className="pcb-entry-actions">
          <Link to={`/monsters/${monster.id}`} target="_blank" rel="noreferrer" title="Open library stat block">
            Stat block
          </Link>
          <Link to={`/monsters/${monster.id}/edit`} target="_blank" rel="noreferrer" title="Edit monster">
            Edit
          </Link>
          <button
            type="button"
            className="btn-ghost"
            title="View this combat's effective stat block"
            onClick={() => setStatBlockOpen(true)}
          >
            Stat Block
          </button>
          <button type="button" className="btn-ghost" onClick={() => forkEntry.mutate(entry.id)}>
            Duplicate as new monster
          </button>
          <button
            type="button"
            className="btn-ghost"
            title="Remove entry"
            onClick={() => deleteEntry.mutate(entry.id)}
          >
            Remove
          </button>
        </div>
        {monster.is_saved_template && (
          <p className="pcb-entry-notice">
            This edits the library monster. Use "Duplicate as new monster" for changes that apply to this
            combat only.
          </p>
        )}
      </td>
      <td>
        <input
          className="input pcb-entry-input"
          type="number"
          value={ac}
          onChange={(e) => onAcChange(Number(e.target.value))}
          aria-label={`AC for ${name}`}
        />
        <HitChanceCell
          ruleSystemId={ruleSystemId}
          attackBonus={partyAvgAttackBonus}
          defense={ac}
          targetHitChancePct={targetPlayerHitPct}
          label="Party hits about"
          suggestLabel="Suggest AC"
          direction="suggest-defense"
          onSuggest={onAcChange}
        />
      </td>
      <td>
        <input
          className="input pcb-entry-input"
          type="number"
          value={attackBonus}
          onChange={(e) => onAttackBonusChange(Number(e.target.value))}
          aria-label={`Attack bonus for ${name}`}
        />
        <HitChanceCell
          ruleSystemId={ruleSystemId}
          attackBonus={attackBonus}
          defense={partyAvgAc}
          targetHitChancePct={targetMonsterHitPct}
          label="Hits average party AC about"
          suggestLabel="Suggest bonus"
          direction="suggest-attack-bonus"
          onSuggest={onAttackBonusChange}
        />
      </td>
      <td>
        <input
          className="input pcb-entry-input"
          type="number"
          min={1}
          value={count}
          onChange={(e) => onCountChange(Number(e.target.value))}
          aria-label={`Count for ${name}`}
        />
      </td>
      <td>
        <input
          className="input pcb-entry-input"
          type="number"
          min={1}
          value={hpEach}
          onChange={(e) => onHpEachChange(Number(e.target.value))}
          aria-label={`HP each for ${name}`}
        />
      </td>
      <td>{groupHp}</td>
      <td>
        <input
          className="input pcb-entry-input"
          type="number"
          min={0}
          max={100}
          step={0.1}
          value={Number(share.toFixed(1))}
          onChange={(e) => onShareChange(Number(e.target.value))}
          aria-label={`Share of HP budget for ${name}`}
        />
        %
      </td>
      <td>
        <input
          type="checkbox"
          checked={entry.hp_locked}
          onChange={(e) => onLockToggle(e.target.checked)}
          aria-label={`Lock ${name}`}
        />
      </td>
      <td>{groupDamage !== null ? groupDamage.toFixed(1) : '—'}</td>
      <td>{damagePerHp !== null ? damagePerHp.toFixed(2) : '—'}</td>
      <td>
        <input
          className="input pcb-entry-input pcb-entry-notes"
          value={notes}
          onChange={(e) => onNotesChange(e.target.value)}
          placeholder="Notes"
          aria-label={`Notes for ${name}`}
        />
      </td>
    </tr>

    {statBlockOpen && statBlock && createPortal(
      <div className="sbm-overlay" onClick={() => { setStatBlockOpen(false); setSbExportData(null) }}>
        <div className="sbm-modal" onClick={(e) => e.stopPropagation()}>
          <div className="sbm-header">
            <h2 className="sbm-title">{statBlock.name}</h2>
            <button
              type="button"
              className="sbm-close"
              onClick={() => { setStatBlockOpen(false); setSbExportData(null) }}
              aria-label="Close"
            >
              ✕
            </button>
          </div>
          <div className="sbm-body">
            <MonsterStatBlockCard
              statBlock={statBlock}
              onRenameMonster={handleRenameMonster}
              onRenameDamageSource={handleRenameDamageSource}
            />
          </div>
          <div className="sbm-footer">
            <button
              type="button"
              className="btn-ghost"
              disabled={exportEntryMutation.isPending}
              onClick={() => void exportEntryMutation.mutateAsync(entry.id).then(setSbExportData)}
            >
              {exportEntryMutation.isPending ? 'Loading…' : 'Export to D&D Beyond'}
            </button>
          </div>
        </div>
      </div>,
      document.body,
    )}

    {sbExportData && createPortal(
      <DnDBeyondExportModal exportData={sbExportData} onClose={() => setSbExportData(null)} />,
      document.body,
    )}
    </>
  )
}
