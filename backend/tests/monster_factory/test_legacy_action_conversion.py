from app.monster_factory.calculators.legacy_action_conversion import (
    LegacyActionInput,
    convert_legacy_actions,
)


def _action(**overrides) -> LegacyActionInput:
    base = dict(
        name="Bite",
        damage_dice="1d8",
        damage_bonus=3,
        damage_type="piercing",
        attack_bonus=5,
        range="5 ft.",
        description="A vicious bite.",
    )
    base.update(overrides)
    return LegacyActionInput(**base)


def test_parses_simple_dice_with_bonus():
    result = convert_legacy_actions([_action(damage_dice="1d8", damage_bonus=3)])
    assert len(result.parsed) == 1
    parsed = result.parsed[0]
    assert parsed.damage_dice_count == 1
    assert parsed.damage_die_size == 8
    assert parsed.flat_modifier == 3
    assert parsed.quantity == 1
    assert not result.unparseable
    assert result.needs_turn is False


def test_parses_dice_without_bonus():
    result = convert_legacy_actions([_action(damage_dice="2d6", damage_bonus=0)])
    parsed = result.parsed[0]
    assert parsed.damage_dice_count == 2
    assert parsed.damage_die_size == 6
    assert parsed.flat_modifier == 0


def test_parses_negative_bonus():
    result = convert_legacy_actions([_action(damage_dice="1d4", damage_bonus=-1)])
    assert result.parsed[0].flat_modifier == -1


def test_dice_parsing_is_case_insensitive():
    result = convert_legacy_actions([_action(damage_dice="2D6")])
    assert result.parsed[0].damage_dice_count == 2
    assert result.parsed[0].damage_die_size == 6


def test_em_dash_sentinel_is_unparseable():
    result = convert_legacy_actions([_action(name="Grapple", damage_dice="—", damage_bonus=0, damage_type="none")])
    assert result.parsed == []
    assert result.unparseable == ["Grapple"]
    assert result.needs_turn is False


def test_garbage_dice_is_unparseable_and_logged_not_dropped():
    result = convert_legacy_actions([_action(name="Weird", damage_dice="banana")])
    assert result.unparseable == ["Weird"]
    # Still counted, just not converted into a DamageSource.
    assert result.parsed == []


def test_duplicate_named_entries_group_into_one_source_with_quantity():
    actions = [_action(name="Claw"), _action(name="Claw"), _action(name="Claw")]
    result = convert_legacy_actions(actions)
    assert len(result.parsed) == 1
    assert result.parsed[0].name == "Claw"
    assert result.parsed[0].quantity == 3
    assert result.needs_turn is True


def test_single_action_quantity_one_does_not_need_a_turn():
    result = convert_legacy_actions([_action(name="Bite")])
    assert result.needs_turn is False


def test_multiple_distinct_actions_need_a_turn():
    actions = [_action(name="Claw"), _action(name="Bite")]
    result = convert_legacy_actions(actions)
    assert len(result.parsed) == 2
    assert result.needs_turn is True


def test_mixed_parseable_and_unparseable_actions():
    actions = [
        _action(name="Claw"),
        _action(name="Grapple", damage_dice="—", damage_bonus=0, damage_type="none"),
    ]
    result = convert_legacy_actions(actions)
    assert [p.name for p in result.parsed] == ["Claw"]
    assert result.unparseable == ["Grapple"]
    # One real parsed action at quantity 1: no combo to assemble into a turn.
    assert result.needs_turn is False


def test_name_type_range_attack_bonus_description_are_carried_over():
    result = convert_legacy_actions([
        _action(
            name="Tail Slap",
            damage_type="bludgeoning",
            range="10 ft.",
            attack_bonus=6,
            description="A heavy tail slap.",
        )
    ])
    parsed = result.parsed[0]
    assert parsed.damage_type == "bludgeoning"
    assert parsed.range_text == "10 ft."
    assert parsed.attack_bonus == 6
    assert parsed.notes == "A heavy tail slap."


def test_no_actions_returns_empty_result():
    result = convert_legacy_actions([])
    assert result.parsed == []
    assert result.unparseable == []
    assert result.needs_turn is False
