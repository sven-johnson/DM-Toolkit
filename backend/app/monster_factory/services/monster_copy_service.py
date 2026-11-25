"""Shared MonsterStatBlock deep-copy helper.

Extracted from the Task 3.2 monster-library duplicate endpoint so Task 3.3's
planned-combat duplicate can reuse it for combat-local monsters without a
second copy of this logic. Copies the stat block, its damage sources (with an
id remap), and its turns + line items (source-backed line items repointed at
the new sources, not the original's).
"""
from __future__ import annotations

import uuid

from sqlalchemy.orm import Session as DBSession

from ...models import CharacterCombatTurn, CharacterCombatTurnLineItem, DamageSource, MonsterStatBlock


def copy_monster_stat_block(
    monster: MonsterStatBlock,
    db: DBSession,
    *,
    name: str | None = None,
    origin: str = "fork",
    is_saved_template: bool | None = None,
) -> MonsterStatBlock:
    copy = MonsterStatBlock(
        id=str(uuid.uuid4()),
        name=name if name is not None else monster.name,
        creature_archetype_id=monster.creature_archetype_id,
        combat_role_archetype_id=monster.combat_role_archetype_id,
        gm_profile_id=monster.gm_profile_id,
        is_boss=monster.is_boss,
        level_tier=monster.level_tier,
        hp=monster.hp, ac=monster.ac, attack_bonus=monster.attack_bonus, save_dc=monster.save_dc,
        speed=monster.speed,
        str_score=monster.str_score, dex_score=monster.dex_score, con_score=monster.con_score,
        int_score=monster.int_score, wis_score=monster.wis_score, cha_score=monster.cha_score,
        damage_immunities=monster.damage_immunities, damage_resistances=monster.damage_resistances,
        condition_immunities=monster.condition_immunities,
        has_legendary_actions=monster.has_legendary_actions,
        legendary_action_count=monster.legendary_action_count,
        has_lair_actions=monster.has_lair_actions,
        legendary_actions=monster.legendary_actions, lair_actions=monster.lair_actions,
        is_saved_template=is_saved_template if is_saved_template is not None else monster.is_saved_template,
        primary_turn_mode=monster.primary_turn_mode,
        image_url=monster.image_url,
        tags=list(monster.tags),
        notes=monster.notes,
        origin=origin,
    )
    db.add(copy)
    db.flush()

    source_id_map: dict[int, int] = {}
    for source in monster.damage_sources:
        new_source = DamageSource(
            monster_stat_block_id=copy.id, name=source.name, kind=source.kind,
            usage_type=source.usage_type, damage_dice_count=source.damage_dice_count,
            damage_die_size=source.damage_die_size, flat_modifier=source.flat_modifier,
            average_override=source.average_override, damage_type=source.damage_type,
            range_text=source.range_text, attack_bonus=source.attack_bonus, save_dc=source.save_dc,
            save_ability=source.save_ability, notes=source.notes, sort_order=source.sort_order,
        )
        db.add(new_source)
        db.flush()
        source_id_map[source.id] = new_source.id

    for turn in monster.combat_turns:
        new_turn = CharacterCombatTurn(
            monster_stat_block_id=copy.id, name=turn.name, turn_type=turn.turn_type,
            is_primary=turn.is_primary, notes=turn.notes, sort_order=turn.sort_order,
        )
        db.add(new_turn)
        db.flush()
        for li in turn.line_items:
            db.add(CharacterCombatTurnLineItem(
                turn_id=new_turn.id,
                damage_source_id=source_id_map.get(li.damage_source_id) if li.damage_source_id else None,
                name=li.name, dice_notation=li.dice_notation, average_damage=li.average_damage,
                quantity=li.quantity, is_bonus_action=li.is_bonus_action, notes=li.notes,
                sort_order=li.sort_order,
            ))

    return copy
