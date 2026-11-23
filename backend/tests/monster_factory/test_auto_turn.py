from app.monster_factory.calculators.auto_turn import (
    AutoTurnLineItemInput,
    AutoTurnSourceInput,
    AutoTurnTurnInput,
    derive_auto_turn,
)


def test_multiattack_turn_beats_single_source():
    # Arcane Burst, 3d10+3 (19.5 average), multiattack x3 = 58.5
    multiattack_turn = AutoTurnTurnInput(
        turn_id=1, sort_order=0,
        line_items=[AutoTurnLineItemInput(damage_source_id=10, is_at_will=True, average=19.5, quantity=3)],
    )
    single_arcane_burst = AutoTurnSourceInput(source_id=10, sort_order=0, average=19.5)

    result = derive_auto_turn([multiattack_turn], [single_arcane_burst])

    assert result is not None
    assert result.kind == "turn"
    assert result.turn_id == 1
    assert result.total == 58.5


def test_standalone_at_will_source_not_in_any_turn_is_a_candidate():
    # An at-will 8d6 area spell on its own (28.0 average) is a candidate,
    # but loses to the 58.5 multiattack.
    multiattack_turn = AutoTurnTurnInput(
        turn_id=1, sort_order=0,
        line_items=[AutoTurnLineItemInput(damage_source_id=10, is_at_will=True, average=19.5, quantity=3)],
    )
    area_spell = AutoTurnSourceInput(source_id=99, sort_order=1, average=28.0)

    result = derive_auto_turn([multiattack_turn], [area_spell])

    assert result is not None
    assert result.kind == "turn"
    assert result.total == 58.5


def test_source_already_referenced_by_a_turn_is_not_a_duplicate_candidate():
    turn = AutoTurnTurnInput(
        turn_id=1, sort_order=0,
        line_items=[AutoTurnLineItemInput(damage_source_id=10, is_at_will=True, average=19.5, quantity=1)],
    )
    same_source_standalone = AutoTurnSourceInput(source_id=10, sort_order=0, average=19.5)

    result = derive_auto_turn([turn], [same_source_standalone])

    assert result is not None
    assert result.kind == "turn"
    assert result.turn_id == 1


def test_non_at_will_source_in_a_turn_disqualifies_that_turn_and_is_never_a_candidate():
    # A turn mixing an at-will and a non-at-will (e.g. recharge) source is
    # not all-at-will, so it's not a candidate at all — and the non-at-will
    # source itself is never a standalone candidate either.
    mixed_turn = AutoTurnTurnInput(
        turn_id=1, sort_order=0,
        line_items=[
            AutoTurnLineItemInput(damage_source_id=10, is_at_will=True, average=10.0, quantity=1),
            AutoTurnLineItemInput(damage_source_id=11, is_at_will=False, average=50.0, quantity=1),
        ],
    )

    result = derive_auto_turn([mixed_turn], [])

    assert result is None


def test_tie_break_goes_to_lowest_sort_order():
    turn_a = AutoTurnTurnInput(
        turn_id=1, sort_order=5,
        line_items=[AutoTurnLineItemInput(damage_source_id=1, is_at_will=True, average=20.0, quantity=1)],
    )
    turn_b = AutoTurnTurnInput(
        turn_id=2, sort_order=2,
        line_items=[AutoTurnLineItemInput(damage_source_id=2, is_at_will=True, average=20.0, quantity=1)],
    )

    result = derive_auto_turn([turn_a, turn_b], [])

    assert result is not None
    assert result.turn_id == 2  # lower sort_order wins the tie


def test_no_candidates_returns_none():
    assert derive_auto_turn([], []) is None


def test_empty_turn_is_not_a_candidate():
    empty_turn = AutoTurnTurnInput(turn_id=1, sort_order=0, line_items=[])
    assert derive_auto_turn([empty_turn], []) is None


def test_single_standalone_source_with_no_turns():
    source = AutoTurnSourceInput(source_id=1, sort_order=0, average=12.0)
    result = derive_auto_turn([], [source])
    assert result is not None
    assert result.kind == "source"
    assert result.source_id == 1
    assert result.total == 12.0
