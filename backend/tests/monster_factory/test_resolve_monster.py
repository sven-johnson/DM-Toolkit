from app.monster_factory.calculators.resolve_monster import (
    LibraryMonsterInput,
    MonsterOverrideInput,
    resolve_monster,
)


def _library(**overrides) -> LibraryMonsterInput:
    base = dict(name="Goblin", hp_each=7, ac=15, attack_bonus=4, damage_per_round=5.5)
    base.update(overrides)
    return LibraryMonsterInput(**base)


def test_no_overrides_everything_resolves_from_library():
    resolved = resolve_monster(_library(), MonsterOverrideInput())

    assert resolved.name.value == "Goblin" and resolved.name.provenance == "library"
    assert resolved.hp_each.value == 7 and resolved.hp_each.provenance == "library"
    assert resolved.ac.value == 15 and resolved.ac.provenance == "library"
    assert resolved.attack_bonus.value == 4 and resolved.attack_bonus.provenance == "library"
    assert resolved.damage_per_round.value == 5.5 and resolved.damage_per_round.provenance == "library"


def test_hp_each_override_wins():
    resolved = resolve_monster(_library(), MonsterOverrideInput(hp_each=20))
    assert resolved.hp_each.value == 20
    assert resolved.hp_each.provenance == "override"
    # Unrelated fields stay on library.
    assert resolved.ac.provenance == "library"


def test_ac_override_wins():
    resolved = resolve_monster(_library(), MonsterOverrideInput(ac_override=18))
    assert resolved.ac.value == 18
    assert resolved.ac.provenance == "override"


def test_attack_bonus_override_wins():
    resolved = resolve_monster(_library(), MonsterOverrideInput(attack_bonus_override=7))
    assert resolved.attack_bonus.value == 7
    assert resolved.attack_bonus.provenance == "override"


def test_name_override_wins():
    resolved = resolve_monster(_library(), MonsterOverrideInput(name_override="Boss Goblin"))
    assert resolved.name.value == "Boss Goblin"
    assert resolved.name.provenance == "override"


def test_damage_override_wins():
    resolved = resolve_monster(_library(), MonsterOverrideInput(damage_override=99.0))
    assert resolved.damage_per_round.value == 99.0
    assert resolved.damage_per_round.provenance == "override"


def test_mixed_partial_overrides_each_field_resolved_independently():
    resolved = resolve_monster(
        _library(),
        MonsterOverrideInput(hp_each=20, damage_override=12.0),
    )
    assert resolved.hp_each.value == 20 and resolved.hp_each.provenance == "override"
    assert resolved.damage_per_round.value == 12.0 and resolved.damage_per_round.provenance == "override"
    assert resolved.name.provenance == "library"
    assert resolved.ac.provenance == "library"
    assert resolved.attack_bonus.provenance == "library"
