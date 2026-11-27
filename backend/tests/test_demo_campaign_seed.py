"""Content checks for the demo campaign seed (Combat Planner rework Task 7.2).

The seed functions themselves call get_db() directly (matching the existing
app/seeds/combat_turns_example.py convention, which has no tests either) and
so bypass this test suite's dependency-override database entirely -- they
were instead verified live against a real MySQL instance: created, re-run
to confirm idempotency, confirmed the planned combat computes a sensible
(non-degenerate) tally, removed cleanly, and re-removed to confirm idempotent
removal too. What *is* meaningfully unit-testable without a database is the
seed data's own content -- this file is that check.
"""
from app.seeds.demo_campaign import CHARACTERS, MONSTERS, CAMPAIGN_NAME, GM_PROFILE_NAME, COMBAT_NAME

# A sample of real D&D terms this seed must never contain -- not an
# exhaustive SRD wordlist, but enough to catch an accidental copy-paste.
FORBIDDEN_TERMS = [
    "Dungeons & Dragons", "D&D", "Wizards of the Coast",
    "Fighter", "Wizard", "Rogue", "Cleric", "Barbarian", "Paladin",
    "Ranger", "Druid", "Bard", "Sorcerer", "Warlock", "Monk", "Artificer",
    "Fireball", "Magic Missile", "Cure Wounds", "Eldritch Blast", "Sneak Attack",
    "Goblin", "Orc", "Beholder", "Mind Flayer", "Owlbear", "Displacer Beast",
]


def _all_seed_text() -> str:
    parts: list[str] = [CAMPAIGN_NAME, GM_PROFILE_NAME, COMBAT_NAME]
    for c in CHARACTERS:
        parts.append(c.name)
        parts.extend(s.name for s in c.sources)
        parts.extend(t.name for t in c.turns)
    for m in MONSTERS:
        parts.append(m.name)
        parts.append(m.role_name)
        parts.append(m.source.name)
    return "\n".join(parts)


def test_no_publisher_class_or_spell_terms_anywhere_in_the_seed():
    text = _all_seed_text()
    lower = text.lower()
    offenders = [term for term in FORBIDDEN_TERMS if term.lower() in lower]
    assert offenders == [], f"Forbidden terms found in seed data: {offenders}"


def test_characters_are_named_by_role_not_class():
    names = [c.name for c in CHARACTERS]
    assert names == ["Vanguard", "Striker", "Support", "Caster"]


def test_monsters_are_a_brute_a_pack_hunter_and_a_boss():
    names = {m.name for m in MONSTERS}
    assert names == {"Brute", "Pack Hunter", "Boss"}
    boss = next(m for m in MONSTERS if m.name == "Boss")
    assert boss.is_boss is True
    pack_hunter = next(m for m in MONSTERS if m.name == "Pack Hunter")
    assert pack_hunter.count_in_combat > 1  # "a pack", not a lone wolf


def test_every_character_has_at_least_one_damage_source_and_a_nova_and_sustained_turn():
    for c in CHARACTERS:
        assert len(c.sources) >= 1, f"{c.name} has no damage sources"
        turn_types = {t.turn_type for t in c.turns if t.is_primary}
        assert turn_types == {"nova", "sustained"}, f"{c.name} is missing a primary nova/sustained turn"


def test_turn_line_items_only_reference_that_character_or_monster_s_own_sources():
    for c in CHARACTERS:
        source_names = {s.name for s in c.sources}
        for turn in c.turns:
            for line in turn.lines:
                assert line.source_name in source_names, (
                    f"{c.name}'s {turn.name!r} turn references undefined source {line.source_name!r}"
                )


def test_dice_count_and_die_size_are_positive_for_every_source():
    all_sources = [s for c in CHARACTERS for s in c.sources] + [m.source for m in MONSTERS]
    for s in all_sources:
        assert s.dice_count > 0, f"{s.name} has non-positive dice_count"
        assert s.die_size > 0, f"{s.name} has non-positive die_size"
