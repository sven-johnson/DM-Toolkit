import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import apiClient from '../api/client'
import type {
  Scene,
  SceneEnemy,
  SceneShopItem,
  Storyline,
  StorylineExportResponse,
  StorylineImportRequest,
  StorylineImportResult,
  StorylineWithScenes,
} from '../types'

export function useStoryline(campaignId: string, storylineId: string) {
  return useQuery<StorylineWithScenes>({
    queryKey: ['storyline', storylineId],
    queryFn: async () => {
      const { data } = await apiClient.get<StorylineWithScenes>(
        `/campaigns/${campaignId}/storylines/${storylineId}`,
      )
      return data
    },
    enabled: !!storylineId,
  })
}

export function useCreateStoryline(campaignId: string) {
  const queryClient = useQueryClient()
  return useMutation<Storyline, Error, { title: string; description?: string | null }>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<Storyline>(
        `/campaigns/${campaignId}/storylines`,
        body,
      )
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaigns', campaignId, 'storylines'] })
      queryClient.invalidateQueries({ queryKey: ['campaign', campaignId] })
    },
  })
}

export function useUpdateStoryline(campaignId: string, storylineId: string) {
  const queryClient = useQueryClient()
  return useMutation<Storyline, Error, { title?: string; description?: string | null }>({
    mutationFn: async (body) => {
      const { data } = await apiClient.put<Storyline>(
        `/campaigns/${campaignId}/storylines/${storylineId}`,
        body,
      )
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['storyline', storylineId] })
      queryClient.invalidateQueries({ queryKey: ['campaigns', campaignId, 'storylines'] })
    },
  })
}

export function useDeleteStoryline(campaignId: string) {
  const queryClient = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (storylineId) => {
      await apiClient.delete(`/campaigns/${campaignId}/storylines/${storylineId}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaigns', campaignId, 'storylines'] })
      queryClient.invalidateQueries({ queryKey: ['campaign', campaignId] })
    },
  })
}

export function useCreateStorylineScene(campaignId: string, storylineId: string) {
  const queryClient = useQueryClient()
  return useMutation<Scene, Error, { title: string; scene_type?: string }>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<Scene>(
        `/campaigns/${campaignId}/storylines/${storylineId}/scenes`,
        body,
      )
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['storyline', storylineId] })
    },
  })
}

export function useReorderStorylineScenes(campaignId: string, storylineId: string) {
  const queryClient = useQueryClient()
  return useMutation<void, Error, string[]>({
    mutationFn: async (sceneIds) => {
      await apiClient.put(
        `/campaigns/${campaignId}/storylines/${storylineId}/scenes/reorder`,
        { scene_ids: sceneIds },
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['storyline', storylineId] })
    },
  })
}

// Scene mutations (used from both session and storyline views)
// queryKey is passed in so each view invalidates its own cache
export function useUpdateScene(queryKey: unknown[]) {
  const queryClient = useQueryClient()
  return useMutation<Scene, Error, { id: string; title?: string; body?: string; dm_notes?: string | null; scene_type?: string; puzzle_clues?: string | null; puzzle_solution?: string | null; music_cue?: string | null }>({
    mutationFn: async ({ id, ...body }) => {
      const { data } = await apiClient.put<Scene>(`/scenes/${id}`, body)
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey })
    },
  })
}

export function useDeleteScene(queryKey: unknown[]) {
  const queryClient = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`/scenes/${id}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey })
    },
  })
}

// Enemies
export function useAddEnemy(queryKey: unknown[]) {
  const queryClient = useQueryClient()
  return useMutation<
    SceneEnemy,
    Error,
    {
      sceneId: string
      name: string
      quantity: number
      saved_encounter_monster_id?: string | null
      attached_saved_encounter_id?: string | null
      attached_encounter_updated_at?: string | null
    }
  >({
    mutationFn: async ({ sceneId, ...body }) => {
      const { data } = await apiClient.post<SceneEnemy>(`/scenes/${sceneId}/enemies`, body)
      return data
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  })
}

export function useUpdateEnemy(queryKey: unknown[]) {
  const queryClient = useQueryClient()
  return useMutation<
    SceneEnemy,
    Error,
    {
      sceneId: string
      enemyId: string
      name?: string
      quantity?: number
      saved_encounter_monster_id?: string | null
      attached_saved_encounter_id?: string | null
      attached_encounter_updated_at?: string | null
    }
  >({
    mutationFn: async ({ sceneId, enemyId, ...body }) => {
      const { data } = await apiClient.put<SceneEnemy>(`/scenes/${sceneId}/enemies/${enemyId}`, body)
      return data
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  })
}

export function useDeleteEnemy(queryKey: unknown[]) {
  const queryClient = useQueryClient()
  return useMutation<void, Error, { sceneId: string; enemyId: string }>({
    mutationFn: async ({ sceneId, enemyId }) => {
      await apiClient.delete(`/scenes/${sceneId}/enemies/${enemyId}`)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  })
}

// Shop items
export function useAddShopItem(queryKey: unknown[]) {
  const queryClient = useQueryClient()
  return useMutation<SceneShopItem, Error, { sceneId: string; name: string; description: string; price: number; currency: string }>({
    mutationFn: async ({ sceneId, ...body }) => {
      const { data } = await apiClient.post<SceneShopItem>(`/scenes/${sceneId}/shop-items`, body)
      return data
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  })
}

export function useUpdateShopItem(queryKey: unknown[]) {
  const queryClient = useQueryClient()
  return useMutation<SceneShopItem, Error, { sceneId: string; itemId: string; name?: string; description?: string; price?: number; currency?: string }>({
    mutationFn: async ({ sceneId, itemId, ...body }) => {
      const { data } = await apiClient.put<SceneShopItem>(`/scenes/${sceneId}/shop-items/${itemId}`, body)
      return data
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  })
}

export function useDeleteShopItem(queryKey: unknown[]) {
  const queryClient = useQueryClient()
  return useMutation<void, Error, { sceneId: string; itemId: string }>({
    mutationFn: async ({ sceneId, itemId }) => {
      await apiClient.delete(`/scenes/${sceneId}/shop-items/${itemId}`)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  })
}

// ---------------------------------------------------------------------------
// Import / export
// ---------------------------------------------------------------------------

export function useImportStorylines(campaignId: string) {
  const queryClient = useQueryClient()
  return useMutation<StorylineImportResult, Error, StorylineImportRequest>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<StorylineImportResult>(
        `/campaigns/${campaignId}/storylines/import`,
        body,
      )
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaigns', campaignId, 'storylines'] })
      queryClient.invalidateQueries({ queryKey: ['campaign', campaignId] })
    },
  })
}

export async function exportAllStorylines(campaignId: string): Promise<void> {
  const { data } = await apiClient.get<StorylineExportResponse>(
    `/campaigns/${campaignId}/storylines/export`,
  )
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'storylines-export.json'
  link.click()
  URL.revokeObjectURL(url)
}

export async function exportStoryline(
  campaignId: string,
  storylineId: string,
  title: string,
): Promise<void> {
  const { data } = await apiClient.get<StorylineExportResponse>(
    `/campaigns/${campaignId}/storylines/${storylineId}/export`,
  )
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `storyline-${title.toLowerCase().replace(/\s+/g, '-')}.json`
  link.click()
  URL.revokeObjectURL(url)
}
