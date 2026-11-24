"""One-time script: convert legacy monster_stat_block.actions JSON into
damage_source + turn records (Combat Planner rework Task 1.4).

Idempotent: only considers monsters whose origin is not already 'legacy', and
marks origin='legacy' on every monster it converts, so a second run finds
nothing left to do.

Defaults to a dry run (prints the plan, commits nothing). Pass --apply to
write the changes for real.

Run from the backend/ directory:
    python -m scripts.migrate_legacy_monster_actions          # dry run
    python -m scripts.migrate_legacy_monster_actions --apply  # writes changes
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from dotenv import load_dotenv
load_dotenv(Path(__file__).parent.parent / ".env")

from app.database import get_db  # noqa: E402
from app.models import (  # noqa: E402
    CharacterCombatTurn,
    CharacterCombatTurnLineItem,
    DamageSource,
    MonsterStatBlock,
)
from app.monster_factory.calculators.legacy_action_conversion import (  # noqa: E402
    LegacyActionInput,
    convert_legacy_actions,
)


def _convert_monster(monster: MonsterStatBlock, db) -> None:
    actions = [LegacyActionInput(**a) for a in (monster.actions or [])]
    result = convert_legacy_actions(actions)

    print(f"  Monster: {monster.name!r} ({monster.id})")
    if not result.parsed:
        print("    (no parseable actions)")
    sources: list[DamageSource] = []
    for item in result.parsed:
        source = DamageSource(
            character_id=None,
            monster_stat_block_id=monster.id,
            name=item.name,
            usage_type="at_will",
            damage_dice_count=item.damage_dice_count,
            damage_die_size=item.damage_die_size,
            flat_modifier=item.flat_modifier,
            damage_type=item.damage_type,
            range_text=item.range_text,
            attack_bonus=item.attack_bonus,
            notes=item.notes,
            sort_order=len(sources),
        )
        db.add(source)
        sources.append(source)
        qty_note = f" x{item.quantity}" if item.quantity > 1 else ""
        bonus_note = f"+{item.flat_modifier}" if item.flat_modifier >= 0 else str(item.flat_modifier)
        print(f"    + damage_source: {item.name}{qty_note} ({item.damage_dice_count}d{item.damage_die_size}{bonus_note})")

    if result.unparseable:
        for name in result.unparseable:
            print(f"    ! unparseable, skipped: {name}")

    if result.needs_turn and sources:
        db.flush()  # assign source.id values before referencing them in line items
        turn = CharacterCombatTurn(
            character_id=None,
            monster_stat_block_id=monster.id,
            name="Multiattack",
            turn_type="standard",
            is_primary=False,
            sort_order=0,
        )
        db.add(turn)
        db.flush()
        for i, (item, source) in enumerate(zip(result.parsed, sources)):
            db.add(
                CharacterCombatTurnLineItem(
                    turn_id=turn.id,
                    damage_source_id=source.id,
                    quantity=item.quantity,
                    sort_order=i,
                )
            )
        print(f"    + turn: Multiattack ({len(sources)} source(s))")

    monster.origin = "legacy"


def run(db, *, apply: bool) -> None:
    monsters = (
        db.query(MonsterStatBlock)
        .filter(MonsterStatBlock.origin != "legacy")
        .all()
    )
    monsters = [m for m in monsters if m.actions]

    if not monsters:
        print("No monsters with legacy actions left to convert.")
        return

    print(f"{'Applying' if apply else 'Dry run'}: {len(monsters)} monster(s) with legacy actions found.")
    for monster in monsters:
        _convert_monster(monster, db)

    if apply:
        db.commit()
        print("Committed.")
    else:
        db.rollback()
        print("Dry run complete, no changes committed. Re-run with --apply to write them.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Write changes (default is dry run)")
    args = parser.parse_args()

    db = next(get_db())
    try:
        run(db, apply=args.apply)
    finally:
        db.close()


if __name__ == "__main__":
    main()
