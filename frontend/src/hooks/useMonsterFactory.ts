import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import apiClient from '../api/client'
import type {
  AbilityFlavor,
  CombatRoleArchetype,
  CreatureArchetype,
  DnDBeyondExport,
  EncounterTemplate,
  EncounterTemplateSlot,
  GenerateEncounterInput,
  GeneratedEncounter,
  GeneratedMonster,
  GMProfile,
  GMProfileCreate,
  GMProfileUpdate,
  PagedTemplates,
  Preset,
  SaveEncounterInput,
  SaveMonsterTemplateInput,
} from '../types/monsterFactory'
import type { MonsterStatBlock } from '../types/monsterLibrary'
import type { CombatDifficultyPreset, CombatDifficultyPresetInput, SavedEncounter } from '../types/plannedCombat'

const BASE = '/monster-factory'

// ── Reference data (read-only) ────────────────────────────────────────────────

export function useCreatureArchetypes() {
  return useQuery<CreatureArchetype[]>({
    queryKey: ['monster-factory', 'creature-archetypes'],
    queryFn: async () => {
      const { data } = await apiClient.get<CreatureArchetype[]>(`${BASE}/creature-archetypes`)
      return data
    },
  })
}

export function useCombatRoles() {
  return useQuery<CombatRoleArchetype[]>({
    queryKey: ['monster-factory', 'combat-roles'],
    queryFn: async () => {
      const { data } = await apiClient.get<CombatRoleArchetype[]>(`${BASE}/combat-roles`)
      return data
    },
  })
}

export function useEncounterTemplates() {
  return useQuery<EncounterTemplate[]>({
    queryKey: ['monster-factory', 'encounter-templates'],
    queryFn: async () => {
      const { data } = await apiClient.get<EncounterTemplate[]>(`${BASE}/encounter-templates`)
      return data
    },
  })
}

export function useEncounterTemplate(id: string | null) {
  return useQuery<EncounterTemplate>({
    queryKey: ['monster-factory', 'encounter-templates', id],
    queryFn: async () => {
      const { data } = await apiClient.get<EncounterTemplate>(`${BASE}/encounter-templates/${id}`)
      return data
    },
    enabled: !!id,
  })
}

/** Edit/delete are rejected by the backend (403) for seeded (non-custom)
 * templates -- callers should only offer these for is_custom templates. */
export function useUpdateEncounterTemplate() {
  const queryClient = useQueryClient()
  return useMutation<EncounterTemplate, Error, { id: string; name?: string; description?: string | null }>({
    mutationFn: async ({ id, ...body }) => {
      const { data } = await apiClient.put<EncounterTemplate>(`${BASE}/encounter-templates/${id}`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-factory', 'encounter-templates'] })
    },
  })
}

export function useUpdateEncounterTemplateSlot() {
  const queryClient = useQueryClient()
  return useMutation<
    EncounterTemplateSlot,
    Error,
    {
      templateId: string
      slotId: string
      label?: string | null
      default_count?: number
      hp_share_pct?: number | null
      damage_share_pct?: number | null
      attacks_per_round?: number | null
    }
  >({
    mutationFn: async ({ templateId, slotId, ...body }) => {
      const { data } = await apiClient.put<EncounterTemplateSlot>(
        `${BASE}/encounter-templates/${templateId}/slots/${slotId}`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-factory', 'encounter-templates'] })
    },
  })
}

export function useDeleteEncounterTemplate() {
  const queryClient = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`${BASE}/encounter-templates/${id}`)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-factory', 'encounter-templates'] })
    },
  })
}

export function useAbilityFlavors() {
  return useQuery<AbilityFlavor[]>({
    queryKey: ['monster-factory', 'ability-flavors'],
    queryFn: async () => {
      const { data } = await apiClient.get<AbilityFlavor[]>(`${BASE}/ability-flavors`)
      return data
    },
  })
}

// ── GM Profiles ───────────────────────────────────────────────────────────────

export function useGMProfiles() {
  return useQuery<GMProfile[]>({
    queryKey: ['monster-factory', 'profiles'],
    queryFn: async () => {
      const { data } = await apiClient.get<GMProfile[]>(`${BASE}/profiles`)
      return data
    },
  })
}

export function useDefaultGMProfile() {
  return useQuery<GMProfile[], Error, GMProfile | undefined>({
    queryKey: ['monster-factory', 'profiles'],
    queryFn: async () => {
      const { data } = await apiClient.get<GMProfile[]>(`${BASE}/profiles`)
      return data
    },
    select: (profiles) => profiles.find((p) => p.is_default),
  })
}

// Saved-encounter (planned combat) hooks moved to usePlannedCombat.ts (Task 4.1).

// ── Monster templates ─────────────────────────────────────────────────────────

export function useMonsterTemplates(page = 1, perPage = 20) {
  return useQuery<PagedTemplates>({
    queryKey: ['monster-factory', 'monster-templates', page, perPage],
    queryFn: async () => {
      const { data } = await apiClient.get<PagedTemplates>(`${BASE}/monsters/templates`, {
        params: { page, per_page: perPage },
      })
      return data
    },
  })
}

export function useMonsterTemplate(id: string | null) {
  return useQuery<MonsterStatBlock>({
    queryKey: ['monster-factory', 'monster-templates', id],
    queryFn: async () => {
      const { data } = await apiClient.get<MonsterStatBlock>(
        `${BASE}/monsters/templates/${id}`,
      )
      return data
    },
    enabled: !!id,
  })
}

// ── Mutations ─────────────────────────────────────────────────────────────────

/** @deprecated Old wizard "generate" flow, superseded by the quickstart
 * suggestion engine. Task 4.9 could not retire this: EncounterCompositionBuilder
 * (inside the old EncounterWizard) still calls it for a live preview, and the
 * wizard itself is still the only thing backing SceneCard's "Create with
 * Monster Factory" button until Task 5.1 replaces that with the Planned
 * Combat builder. Remove once that lands. */
export function useGenerateEncounter() {
  return useMutation<GeneratedEncounter, Error, GenerateEncounterInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<GeneratedEncounter>(`${BASE}/generate`, body)
      return data
    },
  })
}

/** @deprecated Old wizard "save a generated encounter" flow. Still backs
 * SceneMonsterFactoryModal's "Create with Monster Factory" -- see
 * useGenerateEncounter's note above. Use usePlannedCombat.ts's
 * useCreatePlannedCombat for new code. */
export function useSaveEncounter() {
  const queryClient = useQueryClient()
  return useMutation<SavedEncounter, Error, SaveEncounterInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<SavedEncounter>(`${BASE}/encounters`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-factory', 'encounters'] })
    },
  })
}

export function useSaveMonsterTemplate() {
  const queryClient = useQueryClient()
  return useMutation<MonsterStatBlock, Error, SaveMonsterTemplateInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<MonsterStatBlock>(
        `${BASE}/monsters/templates`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-factory', 'monster-templates'] })
    },
  })
}

// useDeleteEncounter moved to usePlannedCombat.ts (Task 4.1) -- deleting a
// planned combat isn't specific to the old wizard flow.

export function useDeleteMonsterTemplate() {
  const queryClient = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`${BASE}/monsters/templates/${id}`)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-factory', 'monster-templates'] })
    },
  })
}

// ── Profile CRUD ──────────────────────────────────────────────────────────────

export function usePresets() {
  return useQuery<Preset[]>({
    queryKey: ['monster-factory', 'presets'],
    queryFn: async () => {
      const { data } = await apiClient.get<Preset[]>(`${BASE}/profiles/presets`)
      return data
    },
  })
}

// ── GM-profile-scoped difficulty presets (Task 3.3) ───────────────────────────
// Distinct from usePresets() above, which lists the static built-in Preset
// bundles used to seed a whole GMProfile. These are a profile's own editable
// CombatDifficultyPreset rows (nova/sustained/tpk rounds, target hit pcts).

const _profilePresetsKey = (profileId: string) => ['monster-factory', 'profiles', profileId, 'presets']

export function useProfilePresets(profileId: string | null) {
  return useQuery<CombatDifficultyPreset[]>({
    queryKey: profileId ? _profilePresetsKey(profileId) : ['monster-factory', 'profiles', null, 'presets'],
    queryFn: async () => {
      const { data } = await apiClient.get<CombatDifficultyPreset[]>(`${BASE}/profiles/${profileId}/presets`)
      return data
    },
    enabled: !!profileId,
  })
}

export function useCreateProfilePreset(profileId: string) {
  const queryClient = useQueryClient()
  return useMutation<CombatDifficultyPreset, Error, CombatDifficultyPresetInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<CombatDifficultyPreset>(
        `${BASE}/profiles/${profileId}/presets`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _profilePresetsKey(profileId) })
    },
  })
}

export function useUpdateProfilePreset(profileId: string) {
  const queryClient = useQueryClient()
  return useMutation<CombatDifficultyPreset, Error, { presetId: string } & CombatDifficultyPresetInput>({
    mutationFn: async ({ presetId, ...body }) => {
      const { data } = await apiClient.put<CombatDifficultyPreset>(
        `${BASE}/profiles/${profileId}/presets/${presetId}`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _profilePresetsKey(profileId) })
    },
  })
}

export function useDeleteProfilePreset(profileId: string) {
  const queryClient = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (presetId) => {
      await apiClient.delete(`${BASE}/profiles/${profileId}/presets/${presetId}`)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _profilePresetsKey(profileId) })
    },
  })
}

export function useCreateProfile() {
  const queryClient = useQueryClient()
  return useMutation<GMProfile, Error, GMProfileCreate>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<GMProfile>(`${BASE}/profiles`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-factory', 'profiles'] })
    },
  })
}

export function useUpdateProfile() {
  const queryClient = useQueryClient()
  return useMutation<GMProfile, Error, { id: string } & GMProfileUpdate>({
    mutationFn: async ({ id, ...body }) => {
      const { data } = await apiClient.put<GMProfile>(`${BASE}/profiles/${id}`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-factory', 'profiles'] })
    },
  })
}

export function useDeleteProfile() {
  const queryClient = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`${BASE}/profiles/${id}`)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-factory', 'profiles'] })
    },
  })
}

export function useDuplicateProfile() {
  const queryClient = useQueryClient()
  return useMutation<GMProfile, Error, { source: GMProfile; newName: string }>({
    mutationFn: async ({ source, newName }) => {
      const payload: GMProfileCreate = {
        name: newName,
        is_default: false,
        lethality: source.lethality,
        combat_duration: source.combat_duration,
        action_economy: source.action_economy,
        hit_rate: source.hit_rate,
        saving_throw: source.saving_throw,
        minion: source.minion,
        warnings: source.warnings,
      }
      const { data } = await apiClient.post<GMProfile>(`${BASE}/profiles`, payload)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-factory', 'profiles'] })
    },
  })
}

export function useSetDefaultProfile() {
  const queryClient = useQueryClient()
  return useMutation<GMProfile, Error, string>({
    mutationFn: async (id) => {
      const { data } = await apiClient.post<GMProfile>(`${BASE}/profiles/${id}/set-default`)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-factory', 'profiles'] })
    },
  })
}

// ── D&D Beyond export ─────────────────────────────────────────────────────────

export function useExportDnDBeyond() {
  return useMutation<DnDBeyondExport, Error, GeneratedMonster>({
    mutationFn: async (monster) => {
      const { data } = await apiClient.post<DnDBeyondExport>(
        `${BASE}/export/dndbeyond`,
        { monster },
      )
      return data
    },
  })
}

// Re-export GeneratedMonster so consumers can import from this module
export type { GeneratedMonster }
