import {
  useCharacterDamageSources,
  useCombatTurns,
  useConvertManualEntries,
  useCreateCombatTurn,
  useCreateLineItem,
  useDeleteCombatTurn,
  useDeleteLineItem,
  useReorderCombatTurns,
  useReorderLineItems,
  useUpdateCharacterDamageSource,
  useUpdateCombatTurn,
  useUpdateLineItem,
} from '../../hooks/useCombatStats'
import { CHARACTER_TURN_EDITOR_CONFIG, TurnEditor } from './TurnEditor'

interface Props {
  characterId: string
}

/** Wires the character-owned turn/line-item/damage-source hooks into the
 * shared, owner-type-generic TurnEditor (Combat Planner rework Task 4.3). */
export function CharacterTurnEditor({ characterId }: Props) {
  const { data: turns = [], isLoading } = useCombatTurns(characterId)
  const { data: damageSources = [] } = useCharacterDamageSources(characterId)

  const createTurn = useCreateCombatTurn(characterId)
  const updateTurn = useUpdateCombatTurn(characterId)
  const deleteTurn = useDeleteCombatTurn(characterId)
  const reorderTurns = useReorderCombatTurns(characterId)

  const createItem = useCreateLineItem(characterId)
  const updateItem = useUpdateLineItem(characterId)
  const deleteItem = useDeleteLineItem(characterId)
  const reorderItems = useReorderLineItems(characterId)

  const convertManual = useConvertManualEntries(characterId)
  const updateSource = useUpdateCharacterDamageSource(characterId)

  return (
    <TurnEditor
      config={CHARACTER_TURN_EDITOR_CONFIG}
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
