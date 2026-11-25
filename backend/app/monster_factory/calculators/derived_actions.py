"""
Derived Actions Text — Task 3.2

Pure functions only; no database access. Builds the Actions section text
(and the multiattack line) from a monster's damage sources and its primary
standard turn, for the stat block detail view and the D&D Beyond export.
"""
from __future__ import annotations

from pydantic import BaseModel


class DerivedActionSource(BaseModel):
    name: str
    kind: str | None = None
    range_text: str | None = None
    attack_bonus: int | None = None
    save_dc: int | None = None
    save_ability: str | None = None
    damage_type: str | None = None
    average_damage: float
    dice_notation: str


class DerivedActionTurnEntry(BaseModel):
    name: str
    quantity: int


def _format_average(average_damage: float) -> str:
    if average_damage == int(average_damage):
        return str(int(average_damage))
    return f"{average_damage:.1f}"


def build_attack_line(source: DerivedActionSource, monster_attack_bonus: int) -> str:
    """One Actions-section line for a single damage source."""
    damage_type = f" {source.damage_type}" if source.damage_type else ""
    avg = _format_average(source.average_damage)

    if source.save_dc is not None:
        ability = source.save_ability or "Dexterity"
        return (
            f"{source.name}. {ability} Saving Throw: DC {source.save_dc}. "
            f"Hit: {avg} ({source.dice_notation}){damage_type} damage."
        )

    is_ranged = bool(source.kind and "ranged" in source.kind.lower())
    attack_word = "Ranged" if is_ranged else "Melee"
    bonus = source.attack_bonus if source.attack_bonus is not None else monster_attack_bonus
    range_text = source.range_text or ("" if is_ranged else "reach 5 ft.")
    range_part = f", {range_text}" if range_text else ""
    return (
        f"{source.name}. {attack_word} Attack: +{bonus} to hit{range_part}. "
        f"Hit: {avg} ({source.dice_notation}){damage_type} damage."
    )


def build_multiattack_line(monster_name: str, turn_entries: list[DerivedActionTurnEntry]) -> str | None:
    """"The <name> makes N attacks: ..." -- only when the primary turn's total
    quantity across all entries is more than one."""
    total_quantity = sum(e.quantity for e in turn_entries)
    if total_quantity <= 1:
        return None
    parts = ", ".join(f"{e.quantity} {e.name}" for e in turn_entries)
    return f"The {monster_name} makes {total_quantity} attacks: {parts}."


def build_derived_actions_text(
    monster_name: str,
    monster_attack_bonus: int,
    damage_sources: list[DerivedActionSource],
    primary_turn_entries: list[DerivedActionTurnEntry] | None = None,
) -> str:
    lines: list[str] = []
    if primary_turn_entries:
        multiattack = build_multiattack_line(monster_name, primary_turn_entries)
        if multiattack:
            lines.append(multiattack)
    for source in damage_sources:
        lines.append(build_attack_line(source, monster_attack_bonus))
    return "\n".join(lines)
