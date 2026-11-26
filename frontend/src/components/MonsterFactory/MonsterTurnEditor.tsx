import {
  useConvertMonsterManualEntries,
  useCreateMonsterLineItem,
  useCreateMonsterTurn,
  useDeleteMonsterLineItem,
  useDeleteMonsterTurn,
  useMonsterDamageSources,
  useMonsterTurns,
  useReorderMonsterLineItems,
  useReorderMonsterTurns,
  useUpdateMonsterDamageSource,
  useUpdateMonsterLineItem,
  useUpdateMonsterTurn,
} from '../../hooks/useMonsterLibrary'
import { MONSTER_TURN_EDITOR_CONFIG, TurnEditor } from '../Characters/TurnEditor'

interface Props {
  monsterId: string
}

/** Wires the monster-owned turn/line-item/damage-source hooks into the
 * shared, owner-type-generic TurnEditor (Combat Planner rework Task 4.4). */
export function MonsterTurnEditor({ monsterId }: Props) {
  const { data: turns = [], isLoading } = useMonsterTurns(monsterId)
  const { data: damageSources = [] } = useMonsterDamageSources(monsterId)

  const createTurn = useCreateMonsterTurn(monsterId)
  const updateTurn = useUpdateMonsterTurn(monsterId)
  const deleteTurn = useDeleteMonsterTurn(monsterId)
  const reorderTurns = useReorderMonsterTurns(monsterId)

  const createItem = useCreateMonsterLineItem(monsterId)
  const updateItem = useUpdateMonsterLineItem(monsterId)
  const deleteItem = useDeleteMonsterLineItem(monsterId)
  const reorderItems = useReorderMonsterLineItems(monsterId)

  const convertManual = useConvertMonsterManualEntries(monsterId)
  const updateSource = useUpdateMonsterDamageSource(monsterId)

  return (
    <TurnEditor
      config={MONSTER_TURN_EDITOR_CONFIG}
      turns={turns}
      isLoading={isLoading}
      damageSources={damageSources}
      onCreateTurn={(input) => createTurn.mutateAsync(input)}
      onUpdateTurn={(turnId, input) => updateTurn.mutateAsync({ turnId, ...input })}
      onDeleteTurn={(turnId) => deleteTurn.mutateAsync(turnId)}
      onReorderTurns={(items) => reorderTurns.mutateAsync(items)}
      onCreateLineItem={(turnId, input) => createItem.mutateAsync({ turnId, ...input })}
      onUpdateLineItem={(turnId, itemId, input) => updateItem.mutateAsync({ turnId, itemId, ...input })}
      onDeleteLineItem={(turnId, itemId) => deleteItem.mutateAsync({ turnId, itemId })}
      onReorderLineItems={(turnId, items) => reorderItems.mutateAsync({ turnId, items })}
      onConvertManual={() => convertManual.mutateAsync()}
      onSaveSource={async (sourceId, body) => { await updateSource.mutateAsync({ sourceId, ...body }) }}
    />
  )
}
