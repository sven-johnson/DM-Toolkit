"""Pure calculator for converting legacy monster_stat_block.actions JSON into
damage_source + turn shapes (Combat Planner rework Task 1.4).

No DB access here — the script layer (backend/scripts/migrate_legacy_monster_actions.py)
converts ORM rows into LegacyActionInput and writes the results back as
DamageSource/CharacterCombatTurn rows.
"""
from __future__ import annotations

import re

from pydantic import BaseModel

_DICE_RE = re.compile(r"^(\d+)d(\d+)$", re.IGNORECASE)


class LegacyActionInput(BaseModel):
    name: str
    damage_dice: str
    damage_bonus: int
    damage_type: str
    attack_bonus: int
    range: str
    description: str


class ParsedDamageSource(BaseModel):
    name: str
    damage_dice_count: int
    damage_die_size: int
    flat_modifier: int
    damage_type: str
    range_text: str
    attack_bonus: int
    notes: str
    quantity: int  # number of duplicate-named entries found (multiattack repeats)


class LegacyConversionResult(BaseModel):
    parsed: list[ParsedDamageSource]
    unparseable: list[str]  # action names whose damage_dice could not be parsed
    needs_turn: bool  # True when there's an actual multiattack combo to assemble


def convert_legacy_actions(actions: list[LegacyActionInput]) -> LegacyConversionResult:
    """Group legacy actions by name (duplicates = multiattack repeat count),
    parse each group's damage_dice, and decide whether a turn wrapper is needed.

    A single parseable action with quantity 1 is left as a standalone
    DamageSource with no turn wrapper: Task 1.2's Auto Turn logic already
    surfaces an unreferenced at-will source as a standalone candidate.
    """
    order: list[str] = []
    groups: dict[str, list[LegacyActionInput]] = {}
    for action in actions:
        if action.name not in groups:
            groups[action.name] = []
            order.append(action.name)
        groups[action.name].append(action)

    parsed: list[ParsedDamageSource] = []
    unparseable: list[str] = []

    for name in order:
        entries = groups[name]
        first = entries[0]
        match = _DICE_RE.match(first.damage_dice.strip())
        if match is None:
            unparseable.append(name)
            continue
        parsed.append(
            ParsedDamageSource(
                name=name,
                damage_dice_count=int(match.group(1)),
                damage_die_size=int(match.group(2)),
                flat_modifier=first.damage_bonus,
                damage_type=first.damage_type,
                range_text=first.range,
                attack_bonus=first.attack_bonus,
                notes=first.description,
                quantity=len(entries),
            )
        )

    needs_turn = len(parsed) > 1 or any(p.quantity > 1 for p in parsed)

    return LegacyConversionResult(parsed=parsed, unparseable=unparseable, needs_turn=needs_turn)
