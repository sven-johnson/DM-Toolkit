"""D&D Beyond homebrew export formatter.

Pure Python — no database access. Formats a monster's derived actions
(damage sources + primary standard turn, same data as the stat block view)
into pre-formatted text sections ready to paste into D&D Beyond's homebrew
monster creation form (Combat Planner rework Task 5.2; previously built from
the retired wizard's GeneratedMonster shape instead).
"""
from __future__ import annotations

import math
import re

from pydantic import BaseModel

from ...models import MonsterStatBlock
from ..calculators.derived_actions import (
    DerivedActionSource,
    DerivedActionTurnEntry,
    build_multiattack_line,
)


# ── Output schema ─────────────────────────────────────────────────────────────

class DnDBeyondExport(BaseModel):
    name: str
    meta_line: str           # e.g. "Large Undead (Shadow), Unaligned"
    cr_suggestion: str       # "—" — Monster Factory doesn't calculate CR
    is_legendary: bool

    # Numeric fields — copy these directly into D&D Beyond's stat block inputs
    hp: int
    hp_dice: str             # e.g. "18d10 + 90"
    ac: int
    speed: str               # e.g. "30 ft."
    str_score: int
    dex_score: int
    con_score: int
    int_score: int
    wis_score: int
    cha_score: int

    # Text sections — paste each into the matching D&D Beyond text field
    special_traits_text: str
    actions_text: str
    bonus_actions_text: str  # "" if none
    reactions_text: str      # "" if none
    legendary_actions_text: str
    lair_actions_text: str
    characteristics_text: str


# ── Helpers ───────────────────────────────────────────────────────────────────

def _size_label(hp: int) -> str:
    if hp < 36:  return "Small"
    if hp < 100: return "Medium"
    if hp < 200: return "Large"
    return "Huge"


def _die_for_hp(hp: int) -> tuple[int, float]:
    """Return (die_sides, average_roll) for an appropriate hit die."""
    if hp < 36:  return 6,  3.5
    if hp < 100: return 8,  4.5
    if hp < 200: return 10, 5.5
    return 12, 6.5


def _hp_dice(hp: int, con_score: int) -> str:
    """Approximate hit dice notation from HP and CON score."""
    die, avg_die = _die_for_hp(hp)
    con_mod = math.floor((con_score - 10) / 2)
    denom   = avg_die + con_mod
    if denom <= 0:
        num_dice = max(1, round(hp / avg_die))
    else:
        num_dice = max(1, round(hp / denom))
    flat = num_dice * con_mod
    base = f"{num_dice}d{die}"
    if flat > 0:  return f"{base} + {flat}"
    if flat < 0:  return f"{base} - {abs(flat)}"
    return base


def _replace_save_dc(text: str) -> str:
    """Replace 'DC N' with D&D Beyond rollable save tag [[/save N]] in free text
    (legendary/lair action descriptions, which carry no separate ability field)."""
    return re.sub(r'DC (\d+)', r'[[/save \1]]', text)


_ABILITY_ABBREV = {
    "strength": "str", "dexterity": "dex", "constitution": "con",
    "intelligence": "int", "wisdom": "wis", "charisma": "cha",
}


def _ability_abbrev(ability: str | None) -> str:
    return _ABILITY_ABBREV.get((ability or "dexterity").lower(), "dex")


def _save_tag(dc: int, ability: str | None) -> str:
    """Rollable save tag with the DC and ability abbreviation: [[/save 15 dex]]."""
    return f"[[/save {dc} {_ability_abbrev(ability)}]]"


def _damage_tag(dice_notation: str) -> str:
    """Rollable damage tag: [[/r 2d6+3]]. dice_notation already has any flat
    modifier baked in (DamageSource.dice_notation)."""
    return f"[[/r {dice_notation}]]"


def _format_derived_source(source: DerivedActionSource, monster_attack_bonus: int) -> str:
    """One Actions-section line for a single damage source, with rollable tags."""
    damage_type = f" {source.damage_type}" if source.damage_type else ""
    tag = _damage_tag(source.dice_notation)

    if source.save_dc is not None:
        ability_name = source.save_ability or "Dexterity"
        return (
            f"***{source.name}.*** {ability_name} Saving Throw: {_save_tag(source.save_dc, source.save_ability)}. "
            f"Hit: {tag}{damage_type} damage."
        )

    is_ranged = bool(source.kind and "ranged" in source.kind.lower())
    attack_word = "Ranged" if is_ranged else "Melee"
    bonus = source.attack_bonus if source.attack_bonus is not None else monster_attack_bonus
    range_text = source.range_text or ("" if is_ranged else "reach 5 ft.")
    range_part = f", {range_text}" if range_text else ""
    return (
        f"***{source.name}.*** {attack_word} Attack: +{bonus} to hit{range_part}. "
        f"Hit: {tag}{damage_type} damage."
    )


def _format_derived_actions(
    monster_name: str,
    monster_attack_bonus: int,
    damage_sources: list[DerivedActionSource],
    primary_turn_entries: list[DerivedActionTurnEntry],
) -> str:
    parts: list[str] = []
    multiattack = build_multiattack_line(monster_name, primary_turn_entries)
    if multiattack:
        parts.append(f"***Multiattack.*** {multiattack}")
    for source in damage_sources:
        parts.append(_format_derived_source(source, monster_attack_bonus))
    return "\n\n".join(parts)


def _format_legendary_actions_raw(actions: list[dict] | None, count: int, name: str) -> str:
    """Legendary actions are plain {name, description} text entries (no
    embedded combat math -- that lives in damage sources/turns instead)."""
    if not actions:
        return ""
    intro = (
        f"The {name} can take {count} legendary action(s), "
        "choosing from the options below. Only one legendary action option can be "
        "used at a time and only at the end of another creature's turn. "
        f"The {name} regains spent legendary actions at the start of its turn."
    )
    lines = [intro]
    for action in actions:
        desc = _replace_save_dc(action.get("description", ""))
        lines.append(f"***{action.get('name', '')}.*** {desc}")
    return "\n\n".join(lines)


def _format_lair_actions_raw(actions: list[dict] | None, name: str) -> str:
    if not actions:
        return ""
    intro = (
        f"On initiative count 20 (losing initiative ties), the {name} "
        "can take a lair action to cause one of the following effects:"
    )
    bullets = [f"• {_replace_save_dc(a.get('description', ''))}" for a in actions]
    return "\n\n".join([intro] + bullets)


# ── Public function ───────────────────────────────────────────────────────────

def generate_dndbeyond_export_from_derived(
    monster: MonsterStatBlock,
    name: str,
    hp: int,
    ac: int,
    attack_bonus: int,
    damage_sources: list[DerivedActionSource],
    primary_turn_entries: list[DerivedActionTurnEntry],
) -> DnDBeyondExport:
    """Build the export from the same derived data as the stat block view,
    with name/hp/ac/attack_bonus already resolved to their per-combat
    effective values (Combat Planner rework Task 5.2)."""
    size = _size_label(hp)

    return DnDBeyondExport(
        name=name,
        meta_line=f"{size} {name}, Unaligned",
        cr_suggestion="—",
        is_legendary=monster.has_legendary_actions,
        hp=hp,
        hp_dice=_hp_dice(hp, monster.con_score),
        ac=ac,
        speed=f"{monster.speed} ft.",
        str_score=monster.str_score,
        dex_score=monster.dex_score,
        con_score=monster.con_score,
        int_score=monster.int_score,
        wis_score=monster.wis_score,
        cha_score=monster.cha_score,
        special_traits_text=monster.notes or "",
        actions_text=_format_derived_actions(name, attack_bonus, damage_sources, primary_turn_entries),
        bonus_actions_text="",
        reactions_text="",
        legendary_actions_text=_format_legendary_actions_raw(
            monster.legendary_actions, monster.legendary_action_count, name,
        ),
        lair_actions_text=_format_lair_actions_raw(monster.lair_actions, name),
        characteristics_text=f"A fearsome {name} generated by Monster Factory.",
    )
