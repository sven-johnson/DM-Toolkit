import { fireEvent, render, screen } from '@testing-library/react'
import { MonsterStatBlockCard } from '../components/MonsterFactory/MonsterStatBlockCard'
import type { CombatStatBlock } from '../types/monsterLibrary'

function makeStatBlock(overrides: Partial<CombatStatBlock> = {}): CombatStatBlock {
  return {
    id: 'm-1', name: 'Bandit', creature_archetype_id: null, combat_role_archetype_id: 'role-1',
    gm_profile_id: null, is_boss: false, level_tier: 1, hp: 20, ac: 14, attack_bonus: 3, save_dc: 10,
    speed: 30, str_score: 14, dex_score: 12, con_score: 12, int_score: 10, wis_score: 10, cha_score: 10,
    damage_immunities: null, damage_resistances: null, condition_immunities: null,
    has_legendary_actions: false, legendary_action_count: 0, has_lair_actions: false,
    actions: null, legendary_actions: null, lair_actions: null, is_saved_template: false,
    external_id: 'ext-1', image_url: null, tags: [], notes: null, origin: 'manual',
    created_at: '2024-01-01', updated_at: '2024-01-01', damage_per_round: 12.5,
    damage_sources: [
      { id: 1, character_id: null, monster_stat_block_id: 'm-1', name: 'Claw', kind: 'melee',
        usage_type: 'at_will', damage_dice_count: 1, damage_die_size: 6, flat_modifier: 2,
        average_override: null, damage_type: 'slashing', range_text: null, attack_bonus: null,
        save_dc: null, save_ability: null, notes: null, sort_order: 0,
        average_damage: 5.5, dice_notation: '1d6+2', created_at: '2024-01-01', updated_at: '2024-01-01' },
      { id: 2, character_id: null, monster_stat_block_id: 'm-1', name: 'Bite', kind: 'melee',
        usage_type: 'at_will', damage_dice_count: 1, damage_die_size: 8, flat_modifier: 2,
        average_override: null, damage_type: 'piercing', range_text: null, attack_bonus: null,
        save_dc: null, save_ability: null, notes: null, sort_order: 1,
        average_damage: 6.5, dice_notation: '1d8+2', created_at: '2024-01-01', updated_at: '2024-01-01' },
    ],
    primary_turn: null,
    derived_actions_text: [
      'The Bandit makes 3 attacks: 2 Claw, 1 Bite.',
      'Claw. Melee Attack: +3 to hit, reach 5 ft.. Hit: 5.5 (1d6+2) slashing damage.',
      'Bite. Melee Attack: +3 to hit, reach 5 ft.. Hit: 6.5 (1d8+2) piercing damage.',
    ].join('\n'),
    overrides_applied: false,
    encounter_id: 'enc-1',
    entry_id: 'entry-1',
    ...overrides,
  }
}

test('renders the multiattack line and each derived action line', () => {
  render(<MonsterStatBlockCard statBlock={makeStatBlock()} />)
  expect(screen.getByText('The Bandit makes 3 attacks: 2 Claw, 1 Bite.')).toBeInTheDocument()
  expect(screen.getByText('Melee Attack: +3 to hit, reach 5 ft.. Hit: 5.5 (1d6+2) slashing damage.')).toBeInTheDocument()
  expect(screen.getByText('Melee Attack: +3 to hit, reach 5 ft.. Hit: 6.5 (1d8+2) piercing damage.')).toBeInTheDocument()
  expect(screen.getByText('Claw')).toBeInTheDocument()
  expect(screen.getByText('Bite')).toBeInTheDocument()
})

test('shows no "Tuned for this combat" badge and the raw values when nothing is overridden', () => {
  render(<MonsterStatBlockCard statBlock={makeStatBlock({ overrides_applied: false })} />)
  expect(screen.queryByText('Tuned for this combat')).not.toBeInTheDocument()
})

test('overrides change the displayed HP, AC, and attack bonus and show the tuned badge', () => {
  render(<MonsterStatBlockCard statBlock={makeStatBlock({
    name: 'Bandit Captain', hp: 40, ac: 18, attack_bonus: 7, overrides_applied: true,
  })} />)
  expect(screen.getByText('Bandit Captain')).toBeInTheDocument()
  expect(screen.getByText('40')).toBeInTheDocument()
  expect(screen.getByText('18')).toBeInTheDocument()
  expect(screen.getByText('+7')).toBeInTheDocument()
  expect(screen.getByText('Tuned for this combat')).toBeInTheDocument()
})

test('renaming the monster name calls onRenameMonster with the new name', () => {
  const onRenameMonster = vi.fn()
  render(<MonsterStatBlockCard statBlock={makeStatBlock()} onRenameMonster={onRenameMonster} />)

  fireEvent.click(screen.getByText('Bandit'))
  const input = screen.getByLabelText('Rename')
  fireEvent.change(input, { target: { value: 'Bandit Captain' } })
  fireEvent.blur(input)

  expect(onRenameMonster).toHaveBeenCalledWith('Bandit Captain')
})

test('renaming an action calls onRenameDamageSource with that source\'s id and the new name', () => {
  const onRenameDamageSource = vi.fn()
  render(<MonsterStatBlockCard statBlock={makeStatBlock()} onRenameDamageSource={onRenameDamageSource} />)

  fireEvent.click(screen.getByText('Bite'))
  const input = screen.getByLabelText('Rename')
  fireEvent.change(input, { target: { value: 'Gnaw' } })
  fireEvent.blur(input)

  expect(onRenameDamageSource).toHaveBeenCalledWith(2, 'Gnaw')
})

test('without rename callbacks, names render as plain (non-editable) text', () => {
  render(<MonsterStatBlockCard statBlock={makeStatBlock()} />)
  fireEvent.click(screen.getByText('Bandit'))
  expect(screen.queryByLabelText('Rename')).not.toBeInTheDocument()
})
