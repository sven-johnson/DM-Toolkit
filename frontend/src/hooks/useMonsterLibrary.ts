import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import apiClient from '../api/client'
import type {
  CharacterTurnSummary,
  ConvertManualResult,
  CreateLineItemInput,
  CreateTurnInput,
  ReorderItemInput,
  TurnLineItemSummary,
  UpdateLineItemInput,
  UpdateTurnInput,
} from '../types'
import type {
  DamageSource,
  DamageSourceCreate,
  DamageSourceUpdate,
  DamageSourceUsage,
  MonsterLibraryCreate,
  MonsterLibraryDetail,
  MonsterLibraryListFilters,
  MonsterLibraryUpdate,
  PagedMonsterLibrary,
} from '../types/monsterLibrary'

const BASE = '/monster-factory/monsters'

// ── Monster library CRUD ──────────────────────────────────────────────────────

const _libraryKey = (filters?: MonsterLibraryListFilters) => ['monster-library', filters ?? {}]
const _monsterKey = (id: string) => ['monster-library', 'detail', id]

export function useMonsterLibraryList(filters: MonsterLibraryListFilters = {}) {
  return useQuery<PagedMonsterLibrary>({
    queryKey: _libraryKey(filters),
    queryFn: async () => {
      const { data } = await apiClient.get<PagedMonsterLibrary>(BASE, { params: filters })
      return data
    },
  })
}

export function useMonsterLibraryDetail(monsterId: string | null) {
  return useQuery<MonsterLibraryDetail>({
    queryKey: _monsterKey(monsterId ?? ''),
    queryFn: async () => {
      const { data } = await apiClient.get<MonsterLibraryDetail>(`${BASE}/${monsterId}`)
      return data
    },
    enabled: !!monsterId,
  })
}

export function useCreateMonster() {
  const queryClient = useQueryClient()
  return useMutation<MonsterLibraryDetail, Error, MonsterLibraryCreate>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<MonsterLibraryDetail>(BASE, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-library'] })
    },
  })
}

export function useUpdateMonster(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<MonsterLibraryDetail, Error, MonsterLibraryUpdate>({
    mutationFn: async (body) => {
      const { data } = await apiClient.put<MonsterLibraryDetail>(`${BASE}/${monsterId}`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterKey(monsterId) })
      void queryClient.invalidateQueries({ queryKey: ['monster-library'] })
    },
  })
}

/** Rejects with a 409 carrying `{ usage: { ... } }` when the monster is
 * referenced by a planned combat. */
export function useDeleteMonster() {
  const queryClient = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (monsterId) => {
      await apiClient.delete(`${BASE}/${monsterId}`)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-library'] })
    },
  })
}

export function useDuplicateMonster() {
  const queryClient = useQueryClient()
  return useMutation<MonsterLibraryDetail, Error, string>({
    mutationFn: async (monsterId) => {
      const { data } = await apiClient.post<MonsterLibraryDetail>(`${BASE}/${monsterId}/duplicate`)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['monster-library'] })
    },
  })
}

export function useSaveMonsterToLibrary() {
  const queryClient = useQueryClient()
  return useMutation<MonsterLibraryDetail, Error, string>({
    mutationFn: async (monsterId) => {
      const { data } = await apiClient.post<MonsterLibraryDetail>(`${BASE}/${monsterId}/save-to-library`)
      return data
    },
    onSuccess: (_data, monsterId) => {
      void queryClient.invalidateQueries({ queryKey: _monsterKey(monsterId) })
      void queryClient.invalidateQueries({ queryKey: ['monster-library'] })
    },
  })
}

export function useUploadMonsterImage(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<{ image_url: string }, Error, File>({
    mutationFn: async (file) => {
      const form = new FormData()
      form.append('file', file)
      const { data } = await apiClient.post<{ image_url: string }>(`${BASE}/${monsterId}/image`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterKey(monsterId) })
    },
  })
}

// ── Monster-owned damage sources ──────────────────────────────────────────────

const _monsterSourcesKey = (monsterId: string) => ['monster-library', monsterId, 'damage-sources']

export function useMonsterDamageSources(monsterId: string) {
  return useQuery<DamageSource[]>({
    queryKey: _monsterSourcesKey(monsterId),
    queryFn: async () => {
      const { data } = await apiClient.get<DamageSource[]>(`${BASE}/${monsterId}/damage-sources`)
      return data
    },
  })
}

export function useCreateMonsterDamageSource(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<DamageSource, Error, DamageSourceCreate>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<DamageSource>(`${BASE}/${monsterId}/damage-sources`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterSourcesKey(monsterId) })
      void queryClient.invalidateQueries({ queryKey: _monsterKey(monsterId) })
    },
  })
}

export function useUpdateMonsterDamageSource(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<DamageSource, Error, { sourceId: number } & DamageSourceUpdate>({
    mutationFn: async ({ sourceId, ...body }) => {
      const { data } = await apiClient.put<DamageSource>(
        `${BASE}/${monsterId}/damage-sources/${sourceId}`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterSourcesKey(monsterId) })
      void queryClient.invalidateQueries({ queryKey: _monsterKey(monsterId) })
      // Resolved turn/line-item totals are computed from the source's
      // current dice math, so any turn referencing it must refetch too.
      void queryClient.invalidateQueries({ queryKey: _monsterTurnsKey(monsterId) })
    },
  })
}

/** Rejects with a 409 carrying `{ usage: DamageSourceUsage }` unless
 * removeFromTurns is set. */
export function useDeleteMonsterDamageSource(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<void, Error, { sourceId: number; removeFromTurns?: boolean }>({
    mutationFn: async ({ sourceId, removeFromTurns }) => {
      await apiClient.delete(`${BASE}/${monsterId}/damage-sources/${sourceId}`, {
        params: removeFromTurns ? { remove_from_turns: true } : undefined,
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterSourcesKey(monsterId) })
      void queryClient.invalidateQueries({ queryKey: _monsterKey(monsterId) })
    },
  })
}

export function useDuplicateMonsterDamageSource(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<DamageSource, Error, number>({
    mutationFn: async (sourceId) => {
      const { data } = await apiClient.post<DamageSource>(
        `${BASE}/${monsterId}/damage-sources/${sourceId}/duplicate`,
      )
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterSourcesKey(monsterId) })
    },
  })
}

export function useMonsterDamageSourceUsage(monsterId: string, sourceId: number | null) {
  return useQuery<DamageSourceUsage>({
    queryKey: [..._monsterSourcesKey(monsterId), sourceId, 'usage'],
    queryFn: async () => {
      const { data } = await apiClient.get<DamageSourceUsage>(
        `${BASE}/${monsterId}/damage-sources/${sourceId}/usage`,
      )
      return data
    },
    enabled: sourceId !== null,
  })
}

// ── Monster turns and line items ──────────────────────────────────────────────

const _monsterTurnsKey = (monsterId: string) => ['monster-library', monsterId, 'turns']

export function useMonsterTurns(monsterId: string) {
  return useQuery<CharacterTurnSummary[]>({
    queryKey: _monsterTurnsKey(monsterId),
    queryFn: async () => {
      const { data } = await apiClient.get<CharacterTurnSummary[]>(`${BASE}/${monsterId}/turns`)
      return data
    },
  })
}

export function useCreateMonsterTurn(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<CharacterTurnSummary, Error, CreateTurnInput>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<CharacterTurnSummary>(`${BASE}/${monsterId}/turns`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterTurnsKey(monsterId) })
      void queryClient.invalidateQueries({ queryKey: _monsterKey(monsterId) })
    },
  })
}

export function useUpdateMonsterTurn(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<CharacterTurnSummary, Error, { turnId: number } & UpdateTurnInput>({
    mutationFn: async ({ turnId, ...body }) => {
      const { data } = await apiClient.put<CharacterTurnSummary>(
        `${BASE}/${monsterId}/turns/${turnId}`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterTurnsKey(monsterId) })
      void queryClient.invalidateQueries({ queryKey: _monsterKey(monsterId) })
    },
  })
}

export function useDeleteMonsterTurn(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<void, Error, number>({
    mutationFn: async (turnId) => {
      await apiClient.delete(`${BASE}/${monsterId}/turns/${turnId}`)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterTurnsKey(monsterId) })
      void queryClient.invalidateQueries({ queryKey: _monsterKey(monsterId) })
    },
  })
}

export function useReorderMonsterTurns(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<{ updated: number }, Error, ReorderItemInput[]>({
    mutationFn: async (body) => {
      const { data } = await apiClient.put<{ updated: number }>(`${BASE}/${monsterId}/turns/reorder`, body)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterTurnsKey(monsterId) })
    },
  })
}

export function useCreateMonsterLineItem(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<TurnLineItemSummary, Error, { turnId: number } & CreateLineItemInput>({
    mutationFn: async ({ turnId, ...body }) => {
      const { data } = await apiClient.post<TurnLineItemSummary>(
        `${BASE}/${monsterId}/turns/${turnId}/items`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterTurnsKey(monsterId) })
      void queryClient.invalidateQueries({ queryKey: _monsterKey(monsterId) })
    },
  })
}

export function useUpdateMonsterLineItem(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<TurnLineItemSummary, Error, { turnId: number; itemId: number } & UpdateLineItemInput>({
    mutationFn: async ({ turnId, itemId, ...body }) => {
      const { data } = await apiClient.put<TurnLineItemSummary>(
        `${BASE}/${monsterId}/turns/${turnId}/items/${itemId}`,
        body,
      )
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterTurnsKey(monsterId) })
      void queryClient.invalidateQueries({ queryKey: _monsterKey(monsterId) })
    },
  })
}

export function useDeleteMonsterLineItem(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<void, Error, { turnId: number; itemId: number }>({
    mutationFn: async ({ turnId, itemId }) => {
      await apiClient.delete(`${BASE}/${monsterId}/turns/${turnId}/items/${itemId}`)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterTurnsKey(monsterId) })
      void queryClient.invalidateQueries({ queryKey: _monsterKey(monsterId) })
    },
  })
}

export function useReorderMonsterLineItems(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<{ updated: number }, Error, { turnId: number; items: ReorderItemInput[] }>({
    mutationFn: async ({ turnId, items }) => {
      const { data } = await apiClient.put<{ updated: number }>(
        `${BASE}/${monsterId}/turns/${turnId}/items/reorder`,
        items,
      )
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterTurnsKey(monsterId) })
    },
  })
}

/** Groups manual line items by name+dice, creates/reuses a damage source per
 * group, and relinks them at quantity 1. Entries that can't be parsed as
 * dice notation are left alone and reported in `skipped`. */
export function useConvertMonsterManualEntries(monsterId: string) {
  const queryClient = useQueryClient()
  return useMutation<ConvertManualResult, Error, void>({
    mutationFn: async () => {
      const { data } = await apiClient.post<ConvertManualResult>(`${BASE}/${monsterId}/turns/convert-manual`)
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: _monsterTurnsKey(monsterId) })
      void queryClient.invalidateQueries({ queryKey: _monsterSourcesKey(monsterId) })
    },
  })
}
