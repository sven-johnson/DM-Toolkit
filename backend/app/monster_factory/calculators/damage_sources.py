"""Pure calculator for damage source math (Combat Planner rework Task 2.1).

No DB access here. Dice/damage math only — hit chance lives in the rule
system layer (backend/app/rule_systems/) since it is die-specific.
"""
from __future__ import annotations

import re

from pydantic import BaseModel

_DICE_NOTATION_RE = re.compile(r"^(\d+)d(\d+)([+-]\d+)?$", re.IGNORECASE)
_FLAT_RE = re.compile(r"^(-?\d+)$")


def parse_dice_notation(text: str) -> tuple[int, int, int] | None:
    """Inverse of format_dice_notation: "3d8+3" -> (3, 8, 3). Returns None when
    text isn't a recognizable dice notation string.

    A flat-only string (no "d", e.g. "5") has no real die size -- 6 is used as
    a placeholder so the result still satisfies DamageSource's die_size CHECK
    constraint (BETWEEN 1 AND 100), since dice_count=0 makes the die size
    irrelevant to the computed average either way.
    """
    text = text.strip()
    match = _DICE_NOTATION_RE.match(text)
    if match:
        dice_count = int(match.group(1))
        die_size = int(match.group(2))
        flat_modifier = int(match.group(3)) if match.group(3) else 0
        return dice_count, die_size, flat_modifier
    flat_match = _FLAT_RE.match(text)
    if flat_match:
        return 0, 6, int(flat_match.group(1))
    return None


def source_average(
    dice_count: int,
    die_size: int,
    flat_modifier: int,
    average_override: float | None = None,
) -> float:
    if average_override is not None:
        return average_override
    return dice_count * (die_size + 1) / 2 + flat_modifier


def format_dice_notation(dice_count: int, die_size: int, flat_modifier: int) -> str:
    if dice_count <= 0:
        return str(flat_modifier)
    notation = f"{dice_count}d{die_size}"
    if flat_modifier > 0:
        return f"{notation}+{flat_modifier}"
    if flat_modifier < 0:
        return f"{notation}{flat_modifier}"
    return notation


def entry_subtotal(average: float, quantity: int) -> float:
    return average * quantity


def turn_total(entries: list[tuple[float, int]]) -> float:
    return sum(entry_subtotal(average, quantity) for average, quantity in entries)


class BreakdownEntry(BaseModel):
    name: str
    average: float
    quantity: int = 1


def breakdown_text(entries: list[BreakdownEntry]) -> str:
    parts = []
    for entry in entries:
        if entry.quantity != 1:
            parts.append(f"{entry.quantity} x {entry.name} ({entry.average})")
        else:
            parts.append(f"{entry.name} ({entry.average})")
    total = turn_total([(entry.average, entry.quantity) for entry in entries])
    return " + ".join(parts) + f" = {total}"
