import pytest

from app.monster_factory.calculators.damage_sources import (
    BreakdownEntry,
    breakdown_text,
    entry_subtotal,
    format_dice_notation,
    parse_dice_notation,
    source_average,
    turn_total,
)


# ── source_average ────────────────────────────────────────────────────────────

def test_source_average_1d4_plus_4():
    assert source_average(1, 4, 4, None) == 6.5


def test_source_average_2d8():
    assert source_average(2, 8, 0, None) == 9


def test_source_average_3d6_minus_1():
    assert source_average(3, 6, -1, None) == 9.5


def test_source_average_0d6_plus_5():
    assert source_average(0, 6, 5, None) == 5


def test_source_average_override_wins():
    assert source_average(2, 8, 3, average_override=42.0) == 42.0


# ── format_dice_notation ─────────────────────────────────────────────────────

def test_format_dice_notation_positive_modifier():
    assert format_dice_notation(2, 8, 3) == "2d8+3"


def test_format_dice_notation_zero_modifier():
    assert format_dice_notation(1, 8, 0) == "1d8"


def test_format_dice_notation_negative_modifier():
    assert format_dice_notation(3, 6, -1) == "3d6-1"


def test_format_dice_notation_zero_dice():
    assert format_dice_notation(0, 6, 5) == "5"


def test_format_dice_notation_zero_dice_and_zero_modifier():
    assert format_dice_notation(0, 6, 0) == "0"


# ── entry_subtotal / turn_total / breakdown_text ─────────────────────────────

def test_entry_subtotal():
    assert entry_subtotal(6.5, 2) == 13.0


def test_turn_total_toms_turn():
    entries = [(6.5, 2), (10.5, 1), (6.5, 1)]
    assert turn_total(entries) == 30.0


def test_breakdown_text_toms_turn():
    entries = [
        BreakdownEntry(name="Dagger", average=6.5, quantity=2),
        BreakdownEntry(name="Sneak Attack", average=10.5, quantity=1),
        BreakdownEntry(name="Offhand", average=6.5, quantity=1),
    ]
    assert breakdown_text(entries) == "2 x Dagger (6.5) + Sneak Attack (10.5) + Offhand (6.5) = 30.0"


# ── parse_dice_notation ───────────────────────────────────────────────────────

def test_parse_dice_notation_plain():
    assert parse_dice_notation("5d10") == (5, 10, 0)


def test_parse_dice_notation_positive_modifier():
    assert parse_dice_notation("3d8+3") == (3, 8, 3)


def test_parse_dice_notation_negative_modifier():
    assert parse_dice_notation("2d6-1") == (2, 6, -1)


def test_parse_dice_notation_flat_only():
    assert parse_dice_notation("5") == (0, 6, 5)


def test_parse_dice_notation_whitespace_is_trimmed():
    assert parse_dice_notation("  3d8+3  ") == (3, 8, 3)


def test_parse_dice_notation_unparseable_returns_none():
    assert parse_dice_notation("see notes") is None
    assert parse_dice_notation("") is None


def test_parse_dice_notation_round_trips_with_format_dice_notation():
    for count, size, modifier in [(2, 8, 3), (1, 8, 0), (3, 6, -1)]:
        notation = format_dice_notation(count, size, modifier)
        assert parse_dice_notation(notation) == (count, size, modifier)
