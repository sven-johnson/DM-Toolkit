"""Pure calculator for damage source math (Combat Planner rework Task 2.1).

No DB access here. Dice/damage math only — hit chance lives in the rule
system layer (backend/app/rule_systems/) since it is die-specific.
"""
from __future__ import annotations

from pydantic import BaseModel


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
