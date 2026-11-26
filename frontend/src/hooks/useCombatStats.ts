import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import apiClient from '../api/client'
import type {
  CampaignDetail,
  CharacterTurnSummary,
  ConvertManualResult,
  CreateLineItemInput,
  CreateTurnInput,
  PartySummaryOut,
  ReorderItemInput,
  RuleSystemBrief,
  StatDefinition,
  StatOut,
  TurnLineItemSummary,
  UpdateLineItemInput,
  UpdateTurnInput,
} from '../types'
import type {
  DamageSource,
  DamageSourceCreate,
  DamageSourceUpdate,
  DamageSourceUsage,
} from '../types/monsterLibrary'

// ── Campaign detail (for rule_system.id) ──────────────────────────────────────

export function useCampaignDetail(campaignId: string | null) {
  return useQuery<CampaignDetail>({
    queryKey: ['campaign-detail', campaignId],
    queryFn: async () => {
      const { data } = await apiClient.get<CampaignDetail>(`/campaigns/${campaignId}`)
      return data
    },
    enabled: !!campaignId,
  })
}

// ── Party summary (used by Monster Factory auto-load) ─────────────────────────

export function usePartySummary(campaignId: string | null | undefined) {
  return useQuery<PartySummaryOut>({
    queryKey: ['party-summary', campaignId],
    queryFn: async () => {
      const { data } = await apiClient.get<PartySummaryOut>(
        `/campaigns/${campaignId}/combat/party-summary`,
      )
      return data
    },
    enabled: !!campaignId,
  })
}

// ── Rule system reference data ────────────────────────────────────────────────

export function useRuleSystems() {
  return useQuery<RuleSystemBrief[]>({
    queryKey: ['rule-systems'],
    queryFn: async () => {
      const { data } = await apiClient.get<RuleSystemBrief[]>('/api/v1/rule-systems')
      return data
    },
  })
}

export function useDefaultRuleSystem() {
  return useQuery<RuleSystemBrief[], Error, RuleSystemBrief | undefined>({
    queryKey: ['rule-systems'],
    queryFn: async () => {
      const { data } = await apiClient.get<RuleSystemBrief[]>('/api/v1/rule-systems')
      return data
    },
    select: (systems) => systems.find((s) => s.is_default),
  })
}

/** Campaign-linked combats use the campaign's rule system; combats with no
 * campaign (manual party override) fall back to the default rule system. */
export function useEncounterRuleSystemId(campaignId: string | null): number | null {
  const { data: campaign } = useCampaignDetail(campaignId)
  const { data: defaultSystem } = useDefaultRuleSystem()
  if (campaignId) return campaign?.rule_system?.id ?? null
  return defaultSystem?.id ?? null
}

// ── Hit chance (Combat Planner rework Task 4.7) -- thin wrappers over the
// rule system's own d20 math; never duplicate this logic in a component. ────

export function useHitChance(
  ruleSystemId: number | null | undefined, attackBonus: number | null, defense: number | null,
) {
  return useQuery<{ hit_chance: number }>({
    queryKey: ['rule-system', ruleSystemId, 'hit-chance', attackBonus, defense],
    queryFn: async () => {
      const { data } = await apiClient.get<{ hit_chance: number }>(
        `/api/v1/rule-systems/${ruleSystemId}/hit-chance`,
        { params: { attack_bonus: attackBonus, defense } },
      )
      return data
    },
    enabled: !!ruleSystemId && attackBonus !== null && defense !== null,
  })
}

export function useSuggestDefense() {
  return useMutation<number, Error, { ruleSystemId: number; attackBonus: number; targetHitChance: number }>({
    mutationFn: async ({ ruleSystemId, attackBonus, targetHitChance }) => {
      const { data } = await apiClient.get<{ defense: number }>(
        `/api/v1/rule-systems/${ruleSystemId}/suggest-defense`,
        { params: { attack_bonus: attackBonus, target_hit_chance: targetHitChance } },
      )
      return data.defense
    },
  })
}

export function useSuggestAttackBonus() {
  return useMutation<number, Error, { ruleSystemId: number; defense: number; targetHitChance: number }>({
    mutationFn: async ({ ruleSystemId, defense, targetHitChance }) => {
      const { data } = await apiClient.get<{ attack_bonus: number }>(
        `/api/v1/rule-systems/${ruleSystemId}/suggest-attack-bonus`,
        { params: { defense, target_hit_chance: targetHitChance } },
      )
      return data.attack_bonus
    },
  })
}

export function useStatDefinitions(ruleSystemId: number | null | undefined) {
  return useQuery<StatDefinition[]>({
    queryKey: ['rule-system', ruleSystemId, 'stat-definitions'],
    queryFn: async () => {
      const { data } = await apiClient.get<StatDefinition[]>(
        `/api/v1/rule-systems/${ruleSystemId}/stat-definitions`,
      )
      return data
    },
    enabled: !!ruleSystemId,
  })
}

// ── Character stats ───────────────────────────────────────────────────────────

export function useCharacterStats(characterId: string) {
  return useQuery<StatOut[]>({
    queryKey: ['character-combat-stats', characterId],
    queryFn: async () => {
      const { data } = await apiClient.get<StatOut[]>(
        `/characters/${characterId}/combat/stats`,
      )
      return data
    },
  })
}

export function useUpsertStats(characterId: string) {
  const qc = useQueryClient()
  return useMutation<StatOut[], Error, Array<{ stat_definition_id: number; value: number; override_modifier?: number | null }>>({
    mutationFn: async (body) => {
      const { data } = await apiClient.put<StatOut[]>(
        `/characters/${characterId}/combat/stats`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['character-combat-stats', characterId] })
    },
  })
}

// ── Combat turns ──────────────────────────────────────────────────────────────

const _turnsKey = (characterId: string) => ['character-combat-turns', characterId]

export function useCombatTurns(characterId: string) {
  return useQuery<CharacterTurnSummary[]>({
    queryKey: _turnsKey(characterId),
    queryFn: async () => {
      const { data } = await apiClient.get<CharacterTurnSummary[]>(
        `/characters/${characterId}/combat/turns`,
      )
      return data
    },
  })
}

export function useCreateCombatTurn(characterId: string) {
  const qc = useQueryClient()
  return useMutation<CharacterTurnSummary, Error, CreateTurnInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<CharacterTurnSummary>(
        `/characters/${characterId}/combat/turns`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: _turnsKey(characterId) })
    },
  })
}

export function useUpdateCombatTurn(characterId: string) {
  const qc = useQueryClient()
  return useMutation<CharacterTurnSummary, Error, { turnId: number } & UpdateTurnInput>({
    mutationFn: async ({ turnId, ...body }) => {
      const { data } = await apiClient.put<CharacterTurnSummary>(
        `/characters/${characterId}/combat/turns/${turnId}`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: _turnsKey(characterId) })
    },
  })
}

export function useDeleteCombatTurn(characterId: string) {
  const qc = useQueryClient()
  return useMutation<void, Error, number>({
    mutationFn: async (turnId) => {
      await apiClient.delete(`/characters/${characterId}/combat/turns/${turnId}`)
    },
    onMutate: async (turnId) => {
      await qc.cancelQueries({ queryKey: _turnsKey(characterId) })
      const prev = qc.getQueryData<CharacterTurnSummary[]>(_turnsKey(characterId))
      qc.setQueryData<CharacterTurnSummary[]>(
        _turnsKey(characterId),
        (old) => old?.filter((t) => t.id !== turnId) ?? [],
      )
      return { prev }
    },
    onError: (_err, _id, ctx) => {
      const c = ctx as { prev?: CharacterTurnSummary[] } | undefined
      if (c?.prev) qc.setQueryData(_turnsKey(characterId), c.prev)
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: _turnsKey(characterId) })
    },
  })
}

export function useReorderCombatTurns(characterId: string) {
  const qc = useQueryClient()
  return useMutation<{ updated: number }, Error, ReorderItemInput[]>({
    mutationFn: async (body) => {
      const { data } = await apiClient.put<{ updated: number }>(
        `/characters/${characterId}/combat/turns/reorder`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: _turnsKey(characterId) })
    },
  })
}

// ── Line items ────────────────────────────────────────────────────────────────
//
// Parameterized by characterId only (not turnId) -- turnId travels with the
// mutate-time variables instead -- so a single hook instance per owner can
// serve every turn card, which is what lets TurnEditor.tsx stay a owner-type-
// generic, purely presentational component (Combat Planner rework Task 4.3).

export function useCreateLineItem(characterId: string) {
  const qc = useQueryClient()
  return useMutation<TurnLineItemSummary, Error, { turnId: number } & CreateLineItemInput>({
    mutationFn: async ({ turnId, ...body }) => {
      const { data } = await apiClient.post<TurnLineItemSummary>(
        `/characters/${characterId}/combat/turns/${turnId}/items`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: _turnsKey(characterId) })
    },
  })
}

export function useUpdateLineItem(characterId: string) {
  const qc = useQueryClient()
  return useMutation<TurnLineItemSummary, Error, { turnId: number; itemId: number } & UpdateLineItemInput>({
    mutationFn: async ({ turnId, itemId, ...body }) => {
      const { data } = await apiClient.put<TurnLineItemSummary>(
        `/characters/${characterId}/combat/turns/${turnId}/items/${itemId}`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: _turnsKey(characterId) })
    },
  })
}

export function useDeleteLineItem(characterId: string) {
  const qc = useQueryClient()
  return useMutation<void, Error, { turnId: number; itemId: number }>({
    mutationFn: async ({ turnId, itemId }) => {
      await apiClient.delete(
        `/characters/${characterId}/combat/turns/${turnId}/items/${itemId}`,
      )
    },
    onMutate: async ({ turnId, itemId }) => {
      await qc.cancelQueries({ queryKey: _turnsKey(characterId) })
      const prev = qc.getQueryData<CharacterTurnSummary[]>(_turnsKey(characterId))
      qc.setQueryData<CharacterTurnSummary[]>(
        _turnsKey(characterId),
        (old) =>
          old?.map((t) =>
            t.id === turnId
              ? {
                  ...t,
                  line_items: t.line_items.filter((li) => li.id !== itemId),
                  turn_total: t.line_items
                    .filter((li) => li.id !== itemId)
                    .reduce((s, li) => s + li.average_damage, 0),
                }
              : t,
          ) ?? [],
      )
      return { prev }
    },
    onError: (_err, _vars, ctx) => {
      const c = ctx as { prev?: CharacterTurnSummary[] } | undefined
      if (c?.prev) qc.setQueryData(_turnsKey(characterId), c.prev)
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: _turnsKey(characterId) })
    },
  })
}

export function useReorderLineItems(characterId: string) {
  const qc = useQueryClient()
  return useMutation<{ updated: number }, Error, { turnId: number; items: ReorderItemInput[] }>({
    mutationFn: async ({ turnId, items }) => {
      const { data } = await apiClient.put<{ updated: number }>(
        `/characters/${characterId}/combat/turns/${turnId}/items/reorder`,
        items,
      )
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: _turnsKey(characterId) })
    },
  })
}

// ── Character-owned damage sources (Combat Planner rework Task 3.1) ──────────

const _sourcesKey = (characterId: string) => ['character-combat-damage-sources', characterId]

export function useCharacterDamageSources(characterId: string) {
  return useQuery<DamageSource[]>({
    queryKey: _sourcesKey(characterId),
    queryFn: async () => {
      const { data } = await apiClient.get<DamageSource[]>(`/characters/${characterId}/combat/damage-sources`)
      return data
    },
  })
}

export function useCreateCharacterDamageSource(characterId: string) {
  const qc = useQueryClient()
  return useMutation<DamageSource, Error, DamageSourceCreate>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<DamageSource>(
        `/characters/${characterId}/combat/damage-sources`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: _sourcesKey(characterId) })
    },
  })
}

export function useUpdateCharacterDamageSource(characterId: string) {
  const qc = useQueryClient()
  return useMutation<DamageSource, Error, { sourceId: number } & DamageSourceUpdate>({
    mutationFn: async ({ sourceId, ...body }) => {
      const { data } = await apiClient.put<DamageSource>(
        `/characters/${characterId}/combat/damage-sources/${sourceId}`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: _sourcesKey(characterId) })
      // Resolved turn/line-item totals are computed from the source's
      // current dice math, so any turn referencing it must refetch too.
      void qc.invalidateQueries({ queryKey: _turnsKey(characterId) })
    },
  })
}

/** Rejects with a 409 carrying `{ detail: { usage: DamageSourceUsage } }`
 * unless removeFromTurns is set. */
export function useDeleteCharacterDamageSource(characterId: string) {
  const qc = useQueryClient()
  return useMutation<void, Error, { sourceId: number; removeFromTurns?: boolean }>({
    mutationFn: async ({ sourceId, removeFromTurns }) => {
      await apiClient.delete(`/characters/${characterId}/combat/damage-sources/${sourceId}`, {
        params: removeFromTurns ? { remove_from_turns: true } : undefined,
      })
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: _sourcesKey(characterId) })
      void qc.invalidateQueries({ queryKey: _turnsKey(characterId) })
    },
  })
}

export function useDuplicateCharacterDamageSource(characterId: string) {
  const qc = useQueryClient()
  return useMutation<DamageSource, Error, number>({
    mutationFn: async (sourceId) => {
      const { data } = await apiClient.post<DamageSource>(
        `/characters/${characterId}/combat/damage-sources/${sourceId}/duplicate`,
      )
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: _sourcesKey(characterId) })
    },
  })
}

export function useCharacterDamageSourceUsage(characterId: string, sourceId: number | null) {
  return useQuery<DamageSourceUsage>({
    queryKey: [..._sourcesKey(characterId), sourceId, 'usage'],
    queryFn: async () => {
      const { data } = await apiClient.get<DamageSourceUsage>(
        `/characters/${characterId}/combat/damage-sources/${sourceId}/usage`,
      )
      return data
    },
    enabled: sourceId !== null,
  })
}

/** Groups manual line items by name+dice, creates/reuses a damage source per
 * group, and relinks them at quantity 1. Entries that can't be parsed as
 * dice notation are left alone and reported in `skipped`. */
export function useConvertManualEntries(characterId: string) {
  const qc = useQueryClient()
  return useMutation<ConvertManualResult, Error, void>({
    mutationFn: async () => {
      const { data } = await apiClient.post<ConvertManualResult>(
        `/characters/${characterId}/combat/turns/convert-manual`,
      )
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: _turnsKey(characterId) })
      void qc.invalidateQueries({ queryKey: _sourcesKey(characterId) })
    },
  })
}
