import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import apiClient from '../api/client'
import type { DnDBeyondExport, EncounterTemplate } from '../types/monsterFactory'
import type { CombatStatBlock } from '../types/monsterLibrary'
import type {
  ApplyPresetInput,
  DistributeRemainderInput,
  DraftPlannedCombat,
  EncounterEntryInput,
  EncounterEntryReorderItem,
  EncounterEntryUpdateInput,
  EncounterListFilters,
  EncounterUpdateInput,
  EntryWriteResult,
  KillOrderResult,
  NameSuggestion,
  NameSuggestionCreate,
  NameSuggestionKind,
  PagedEncounters,
  PlannedCombatCreateInput,
  QuickstartInput,
  SaveAsTemplateInput,
  SavedEncounter,
} from '../types/plannedCombat'

const BASE = '/monster-factory/encounters'

// ── Planned combat CRUD ───────────────────────────────────────────────────────

const _encountersKey = (filters?: EncounterListFilters) => ['planned-combats', filters ?? {}]
const _encounterKey = (id: string) => ['planned-combats', 'detail', id]

export function usePlannedCombats(filters: EncounterListFilters = {}) {
  return useQuery<PagedEncounters>({
    queryKey: _encountersKey(filters),
    queryFn: async () => {
      const { data } = await apiClient.get<PagedEncounters>(BASE, { params: filters })
      return data
    },
  })
}

export function usePlannedCombat(id: string | null) {
  return useQuery<SavedEncounter>({
    queryKey: _encounterKey(id ?? ''),
    queryFn: async () => {
      const { data } = await apiClient.get<SavedEncounter>(`${BASE}/${id}`)
      return data
    },
    enabled: !!id,
  })
}

/** Create a blank combat, or persist a quickstart draft (set `draft` and a
 * matching `preset_id`). See PlannedCombatCreateInput. */
export function useCreatePlannedCombat() {
  const queryClient = useQueryClient()
  return useMutation<SavedEncounter, Error, PlannedCombatCreateInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<SavedEncounter>(BASE, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['planned-combats'] })
    },
  })
}

export function useUpdatePlannedCombat(id: string) {
  const queryClient = useQueryClient()
  return useMutation<SavedEncounter, Error, EncounterUpdateInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.put<SavedEncounter>(`${BASE}/${id}`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _encounterKey(id) })
      void queryClient.invalidateQueries({ queryKey: ['planned-combats'] })
    },
  })
}

export function useDeletePlannedCombat() {
  const queryClient = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`${BASE}/${id}`)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['planned-combats'] })
    },
  })
}

export function useDuplicatePlannedCombat() {
  const queryClient = useQueryClient()
  return useMutation<SavedEncounter, Error, string>({
    mutationFn: async (id) => {
      const { data } = await apiClient.post<SavedEncounter>(`${BASE}/${id}/duplicate`)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['planned-combats'] })
    },
  })
}

export function useRefreshPlannedCombatParty(id: string) {
  const queryClient = useQueryClient()
  return useMutation<SavedEncounter, Error, void>({
    mutationFn: async () => {
      const { data } = await apiClient.post<SavedEncounter>(`${BASE}/${id}/refresh-party`)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _encounterKey(id) })
    },
  })
}

export function useApplyPlannedCombatPreset(id: string) {
  const queryClient = useQueryClient()
  return useMutation<SavedEncounter, Error, ApplyPresetInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<SavedEncounter>(`${BASE}/${id}/apply-preset`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _encounterKey(id) })
    },
  })
}

export function useDistributeRemainder(id: string) {
  const queryClient = useQueryClient()
  return useMutation<SavedEncounter, Error, DistributeRemainderInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<SavedEncounter>(`${BASE}/${id}/distribute-remainder`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _encounterKey(id) })
    },
  })
}

export function useSaveAsTemplate(id: string) {
  const queryClient = useQueryClient()
  return useMutation<EncounterTemplate, Error, SaveAsTemplateInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<EncounterTemplate>(`${BASE}/${id}/save-as-template`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-factory', 'encounter-templates'] })
    },
  })
}

// ── Entries ───────────────────────────────────────────────────────────────────
// Every entry write returns the updated BudgetTally alongside the entry.

export function useCreateEncounterEntry(encounterId: string) {
  const queryClient = useQueryClient()
  return useMutation<EntryWriteResult, Error, EncounterEntryInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<EntryWriteResult>(`${BASE}/${encounterId}/entries`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _encounterKey(encounterId) })
    },
  })
}

export function useUpdateEncounterEntry(encounterId: string) {
  const queryClient = useQueryClient()
  return useMutation<EntryWriteResult, Error, { entryId: string } & EncounterEntryUpdateInput>({
    mutationFn: async ({ entryId, ...body }) => {
      const { data } = await apiClient.put<EntryWriteResult>(
        `${BASE}/${encounterId}/entries/${entryId}`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _encounterKey(encounterId) })
    },
  })
}

export function useDeleteEncounterEntry(encounterId: string) {
  const queryClient = useQueryClient()
  return useMutation<EntryWriteResult, Error, string>({
    mutationFn: async (entryId) => {
      const { data } = await apiClient.delete<EntryWriteResult>(`${BASE}/${encounterId}/entries/${entryId}`)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _encounterKey(encounterId) })
    },
  })
}

/** "Duplicate as new monster" -- forks the entry's monster as a combat-local
 * copy and relinks the entry to it, leaving the original untouched. */
export function useForkEncounterEntry(encounterId: string) {
  const queryClient = useQueryClient()
  return useMutation<EntryWriteResult, Error, string>({
    mutationFn: async (entryId) => {
      const { data } = await apiClient.post<EntryWriteResult>(`${BASE}/${encounterId}/entries/${entryId}/fork`)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _encounterKey(encounterId) })
    },
  })
}

export function useReorderEncounterEntries(encounterId: string) {
  const queryClient = useQueryClient()
  return useMutation<EntryWriteResult, Error, EncounterEntryReorderItem[]>({
    mutationFn: async (body) => {
      const { data } = await apiClient.put<EntryWriteResult>(
        `${BASE}/${encounterId}/entries/reorder`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _encounterKey(encounterId) })
    },
  })
}

/** All three target-priority strategies' round-by-round curves for one
 * encounter (Combat Planner rework Task 6.1, optional). */
export function useKillOrder(encounterId: string, enabled: boolean = true) {
  return useQuery<KillOrderResult>({
    queryKey: [..._encounterKey(encounterId), 'kill-order'],
    queryFn: async () => {
      const { data } = await apiClient.get<KillOrderResult>(`${BASE}/${encounterId}/kill-order`)
      return data
    },
    enabled,
  })
}

/** The override-resolved stat block for one entry (Combat Planner rework
 * Task 5.2) -- reads from damage sources and the primary standard turn,
 * never the legacy actions JSON. */
export function useEntryStatBlock(encounterId: string, entryId: string | null) {
  return useQuery<CombatStatBlock>({
    queryKey: [..._encounterKey(encounterId), 'entries', entryId, 'stat-block'],
    queryFn: async () => {
      const { data } = await apiClient.get<CombatStatBlock>(
        `${BASE}/${encounterId}/entries/${entryId}/stat-block`,
      )
      return data
    },
    enabled: !!entryId,
  })
}

export function useExportEntryDnDBeyond(encounterId: string) {
  return useMutation<DnDBeyondExport, Error, string>({
    mutationFn: async (entryId) => {
      const { data } = await apiClient.post<DnDBeyondExport>(
        `${BASE}/${encounterId}/entries/${entryId}/export/dndbeyond`,
      )
      return data
    },
  })
}

// ── Quickstart ─────────────────────────────────────────────────────────────────
// Returns an unpersisted draft; persist it via useCreatePlannedCombat with
// { draft, preset_id, ... }.

export function useQuickstart() {
  return useMutation<DraftPlannedCombat, Error, QuickstartInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<DraftPlannedCombat>('/monster-factory/quickstart', body)
      return data
    },
  })
}

// ── Name suggestions ─────────────────────────────────────────────────────────

const NAME_SUGGESTIONS_BASE = '/monster-factory/name-suggestions'

export function useNameSuggestions(kind: NameSuggestionKind, q?: string, gmProfileId?: string | null) {
  return useQuery<NameSuggestion[]>({
    queryKey: ['name-suggestions', kind, q ?? '', gmProfileId ?? null],
    queryFn: async () => {
      const { data } = await apiClient.get<NameSuggestion[]>(NAME_SUGGESTIONS_BASE, {
        params: { kind, q, gm_profile_id: gmProfileId ?? undefined },
      })
      return data
    },
  })
}

export function useCreateNameSuggestion() {
  const queryClient = useQueryClient()
  return useMutation<NameSuggestion, Error, NameSuggestionCreate>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<NameSuggestion>(NAME_SUGGESTIONS_BASE, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['name-suggestions'] })
    },
  })
}

/** Only custom suggestions can be deleted; seeded defaults reject with 400. */
export function useDeleteNameSuggestion() {
  const queryClient = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`${NAME_SUGGESTIONS_BASE}/${id}`)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['name-suggestions'] })
    },
  })
}

// ── VTT export (Combat Planner rework Task 5.3) ───────────────────────────────

function vttFilename(combatName: string, ext: 'json' | 'zip'): string {
  const slug = combatName.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') || 'combat'
  return `${slug}.vtt.${ext}`
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

/** Downloads the versioned VTT export payload alone, as a .json file. */
export async function exportVttJson(encounterId: string, combatName: string, includeNotes: boolean): Promise<void> {
  const { data } = await apiClient.get(`${BASE}/${encounterId}/export/vtt`, {
    params: { format: 'json', include_notes: includeNotes },
  })
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), vttFilename(combatName, 'json'))
}

/** Downloads the same payload bundled with an images/ folder, as a .zip file. */
export async function exportVttZip(encounterId: string, combatName: string, includeNotes: boolean): Promise<void> {
  const { data } = await apiClient.get<Blob>(`${BASE}/${encounterId}/export/vtt`, {
    params: { format: 'zip', include_notes: includeNotes },
    responseType: 'blob',
  })
  downloadBlob(data, vttFilename(combatName, 'zip'))
}
