import { useQuery } from '@tanstack/react-query'
import apiClient from '../api/client'
import type { CombatStatBlock } from '../types/monsterLibrary'

export function useEnemyStatBlock(sceneId: string | null, enemyId: string | null) {
  return useQuery<CombatStatBlock>({
    queryKey: ['scene-enemy-stat-block', sceneId, enemyId],
    queryFn: async () => {
      const { data } = await apiClient.get<CombatStatBlock>(
        `/scenes/${sceneId}/enemies/${enemyId}/stat-block`,
      )
      return data
    },
    enabled: !!sceneId && !!enemyId,
  })
}
