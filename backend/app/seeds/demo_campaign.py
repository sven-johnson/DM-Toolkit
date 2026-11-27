"""Seed a generic demo campaign, so demonstrations never show real players.

Idempotent: if a campaign named "Demo Campaign" already exists, the whole
seed is skipped (nothing partially created). Creates:
  - Campaign "Demo Campaign"
  - Four characters named by role, not class: Vanguard, Striker, Support, Caster
  - Damage sources per character, with nova and sustained turns
  - Three library monsters (a brute, a pack hunter, a boss) with damage
    sources and standard turns
  - A GM profile ("Demo GM Profile") and one planned combat on its Lethal
    preset, using those three monsters

No publisher terms, class names, spell names, or copied stat blocks appear
anywhere in the seeded text -- character/monster/ability names are generic
(role or plain physical-attack words only).

Usage:
  cd backend
  python -m app.seeds.demo_campaign           # create
  python -m app.seeds.demo_campaign --remove  # remove, cleanly
"""
from __future__ import annotations

import sys
import uuid
from dataclasses import dataclass, field


# ── Seed data (generic, no publisher terms / class / spell names) ────────────

CAMPAIGN_NAME = "Demo Campaign"
GM_PROFILE_NAME = "Demo GM Profile"
GM_PROFILE_PRESET = "Balanced"  # one of _PRESETS in app.routers.monster_factory
COMBAT_NAME = "Demo Planned Combat"
COMBAT_DIFFICULTY_PRESET = "Lethal"


@dataclass
class DamageSourceSpec:
    name: str
    dice_count: int
    die_size: int
    flat_modifier: int = 0
    kind: str = "melee"


@dataclass
class TurnLineSpec:
    source_name: str
    quantity: int = 1


@dataclass
class TurnSpec:
    name: str
    turn_type: str
    is_primary: bool
    lines: list[TurnLineSpec]


@dataclass
class CharacterSpec:
    name: str
    level: int
    max_hp: int
    ac: int
    str_score: int = 10
    dex_score: int = 10
    con_score: int = 10
    int_score: int = 10
    wis_score: int = 10
    cha_score: int = 10
    sources: list[DamageSourceSpec] = field(default_factory=list)
    turns: list[TurnSpec] = field(default_factory=list)


CHARACTERS: list[CharacterSpec] = [
    CharacterSpec(
        name="Vanguard", level=5, max_hp=45, ac=17,
        str_score=16, dex_score=12, con_score=15, int_score=10, wis_score=11, cha_score=10,
        sources=[DamageSourceSpec("Sword Strike", 1, 8, 4, kind="melee")],
        turns=[
            TurnSpec("Nova", "nova", True, [TurnLineSpec("Sword Strike", quantity=3)]),
            TurnSpec("Sustained", "sustained", True, [TurnLineSpec("Sword Strike", quantity=2)]),
        ],
    ),
    CharacterSpec(
        name="Striker", level=5, max_hp=32, ac=15,
        str_score=10, dex_score=17, con_score=13, int_score=10, wis_score=10, cha_score=12,
        sources=[
            DamageSourceSpec("Sword Strike", 1, 8, 4, kind="melee"),
            DamageSourceSpec("Offhand Strike", 1, 6, 2, kind="melee"),
            DamageSourceSpec("Precision Bonus", 2, 6, 0, kind="melee"),
        ],
        turns=[
            TurnSpec("Nova", "nova", True, [
                TurnLineSpec("Sword Strike"), TurnLineSpec("Offhand Strike"), TurnLineSpec("Precision Bonus"),
            ]),
            TurnSpec("Sustained", "sustained", True, [
                TurnLineSpec("Sword Strike"), TurnLineSpec("Offhand Strike"),
            ]),
        ],
    ),
    CharacterSpec(
        name="Support", level=5, max_hp=30, ac=14,
        str_score=12, dex_score=11, con_score=13, int_score=10, wis_score=16, cha_score=14,
        sources=[DamageSourceSpec("Sword Strike", 1, 8, 4, kind="melee")],
        turns=[
            TurnSpec("Nova", "nova", True, [TurnLineSpec("Sword Strike")]),
            TurnSpec("Sustained", "sustained", True, [TurnLineSpec("Sword Strike")]),
        ],
    ),
    CharacterSpec(
        name="Caster", level=5, max_hp=26, ac=13,
        str_score=8, dex_score=13, con_score=12, int_score=16, wis_score=12, cha_score=10,
        sources=[
            DamageSourceSpec("Bolt", 2, 10, 0, kind="ranged"),
            DamageSourceSpec("Burst", 4, 6, 0, kind="ranged"),
        ],
        turns=[
            TurnSpec("Nova", "nova", True, [TurnLineSpec("Burst"), TurnLineSpec("Bolt")]),
            TurnSpec("Sustained", "sustained", True, [TurnLineSpec("Bolt")]),
        ],
    ),
]


@dataclass
class MonsterSpec:
    name: str
    role_name: str
    is_boss: bool
    hp: int
    ac: int
    attack_bonus: int
    save_dc: int
    source: DamageSourceSpec
    turn_quantity: int
    count_in_combat: int


MONSTERS: list[MonsterSpec] = [
    MonsterSpec(
        name="Brute", role_name="Bruiser", is_boss=False,
        hp=60, ac=15, attack_bonus=6, save_dc=14,
        source=DamageSourceSpec("Claw", 2, 6, 4, kind="melee"),
        turn_quantity=2, count_in_combat=1,
    ),
    MonsterSpec(
        name="Pack Hunter", role_name="Minion", is_boss=False,
        hp=15, ac=13, attack_bonus=5, save_dc=12,
        source=DamageSourceSpec("Bite", 1, 8, 3, kind="melee"),
        turn_quantity=1, count_in_combat=3,
    ),
    MonsterSpec(
        name="Boss", role_name="Boss", is_boss=True,
        hp=180, ac=18, attack_bonus=9, save_dc=17,
        source=DamageSourceSpec("Slam", 3, 8, 6, kind="melee"),
        turn_quantity=2, count_in_combat=1,
    ),
]


# ── Seed function ──────────────────────────────────────────────────────────────

def _load_env() -> None:
    """Load .env if DATABASE_URL isn't already set (for running outside uvicorn)."""
    import os
    from pathlib import Path

    if os.environ.get("DATABASE_URL"):
        return
    env_path = Path(__file__).parent.parent.parent / ".env"
    if env_path.exists():
        for line in env_path.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, _, v = line.partition("=")
                os.environ.setdefault(k.strip(), v.strip())


def seed_demo_campaign() -> None:
    """Create the demo campaign and all its combat data. Idempotent: skips
    entirely (logs and returns) if "Demo Campaign" already exists."""
    _load_env()

    from ..database import get_db
    from ..models import (
        Campaign,
        Character,
        CharacterCombatTurn,
        CharacterCombatTurnLineItem,
        CombatDifficultyPreset,
        CombatRoleArchetype,
        DamageSource,
        GMProfile,
        MonsterStatBlock,
        SavedEncounter,
        SavedEncounterMonster,
    )
    from ..monster_factory_schemas import GMProfileCreate
    from ..monster_factory.services.planned_combat_service import apply_preset, refresh_party
    from ..routers.monster_factory import _PRESETS, _do_create_profile

    db = next(get_db())
    try:
        existing = db.query(Campaign).filter(Campaign.name == CAMPAIGN_NAME).first()
        if existing:
            print(f"  SKIP  Campaign {CAMPAIGN_NAME!r} already exists (id={existing.id}) -- nothing to do.")
            return

        campaign = Campaign(id=str(uuid.uuid4()), name=CAMPAIGN_NAME)
        db.add(campaign)
        db.flush()
        print(f"  OK    Created campaign {CAMPAIGN_NAME!r} (id={campaign.id})")

        # ── Characters, damage sources, turns ──
        for spec in CHARACTERS:
            char = Character(
                id=str(uuid.uuid4()), campaign_id=campaign.id, name=spec.name, level=spec.level,
                max_hp=spec.max_hp, ac=spec.ac,
                str_score=spec.str_score, dex_score=spec.dex_score, con_score=spec.con_score,
                int_score=spec.int_score, wis_score=spec.wis_score, cha_score=spec.cha_score,
            )
            db.add(char)
            db.flush()

            source_ids: dict[str, int] = {}
            for s in spec.sources:
                source = DamageSource(
                    character_id=char.id, name=s.name, kind=s.kind,
                    damage_dice_count=s.dice_count, damage_die_size=s.die_size, flat_modifier=s.flat_modifier,
                )
                db.add(source)
                db.flush()
                source_ids[s.name] = source.id

            nova_total = sustained_total = 0.0
            avg_roll = lambda s: s.dice_count * (s.die_size + 1) / 2 + s.flat_modifier  # noqa: E731
            avg_by_name = {s.name: avg_roll(s) for s in spec.sources}

            for sort_idx, turn_spec in enumerate(spec.turns):
                turn = CharacterCombatTurn(
                    character_id=char.id, name=turn_spec.name, turn_type=turn_spec.turn_type,
                    is_primary=turn_spec.is_primary, sort_order=sort_idx,
                )
                db.add(turn)
                db.flush()
                turn_total = 0.0
                for li_idx, line in enumerate(turn_spec.lines):
                    db.add(CharacterCombatTurnLineItem(
                        turn_id=turn.id, damage_source_id=source_ids[line.source_name],
                        quantity=line.quantity, sort_order=li_idx,
                    ))
                    turn_total += avg_by_name[line.source_name] * line.quantity
                if turn_spec.turn_type == "nova" and turn_spec.is_primary:
                    nova_total = turn_total
                if turn_spec.turn_type == "sustained" and turn_spec.is_primary:
                    sustained_total = turn_total

            print(f"  OK    Character {spec.name!r}: nova {nova_total:.1f}, sustained {sustained_total:.1f}")

        db.commit()

        # ── Library monsters ──
        monster_ids: dict[str, str] = {}
        for spec in MONSTERS:
            role = db.query(CombatRoleArchetype).filter(CombatRoleArchetype.name == spec.role_name).first()
            if role is None:
                print(f"  SKIP  Monster {spec.name!r} -- combat role {spec.role_name!r} not seeded", file=sys.stderr)
                continue

            monster = MonsterStatBlock(
                id=str(uuid.uuid4()), name=spec.name, combat_role_archetype_id=role.id,
                is_boss=spec.is_boss, level_tier=2, hp=spec.hp, ac=spec.ac,
                attack_bonus=spec.attack_bonus, save_dc=spec.save_dc,
                is_saved_template=True, origin="manual", primary_turn_mode="manual",
            )
            db.add(monster)
            db.flush()

            source = DamageSource(
                monster_stat_block_id=monster.id, name=spec.source.name, kind=spec.source.kind,
                damage_dice_count=spec.source.dice_count, damage_die_size=spec.source.die_size,
                flat_modifier=spec.source.flat_modifier,
            )
            db.add(source)
            db.flush()

            turn = CharacterCombatTurn(
                monster_stat_block_id=monster.id, name="Standard", turn_type="standard",
                is_primary=True, sort_order=0,
            )
            db.add(turn)
            db.flush()
            db.add(CharacterCombatTurnLineItem(
                turn_id=turn.id, damage_source_id=source.id, quantity=spec.turn_quantity, sort_order=0,
            ))
            db.commit()

            avg_roll = spec.source.dice_count * (spec.source.die_size + 1) / 2 + spec.source.flat_modifier
            print(f"  OK    Monster {spec.name!r}: hp {spec.hp}, {avg_roll * spec.turn_quantity:.1f} dmg/round")
            monster_ids[spec.name] = monster.id

        # ── GM profile (from a built-in preset, for its own difficulty presets) ──
        preset_data = _PRESETS[GM_PROFILE_PRESET]
        profile_body = GMProfileCreate(
            name=GM_PROFILE_NAME, is_default=False,
            **{k: v for k, v in preset_data.items() if k != "description"},
        )
        profile = _do_create_profile(db, profile_body)
        print(f"  OK    Created GM profile {GM_PROFILE_NAME!r} from the {GM_PROFILE_PRESET!r} preset")

        lethal_preset = (
            db.query(CombatDifficultyPreset)
            .filter(
                CombatDifficultyPreset.gm_profile_id == profile.id,
                CombatDifficultyPreset.name == COMBAT_DIFFICULTY_PRESET,
            )
            .first()
        )
        if lethal_preset is None:
            print(f"  SKIP  No {COMBAT_DIFFICULTY_PRESET!r} preset on the new GM profile", file=sys.stderr)
            return

        # ── Planned combat ──
        encounter = SavedEncounter(
            id=str(uuid.uuid4()), name=COMBAT_NAME, gm_profile_id=profile.id, campaign_id=campaign.id,
            difficulty="medium", party_size=1, party_avg_level=1, party_avg_hp=0.0, party_total_hp=0.0,
            party_lowest_hp=0, party_avg_ac=0.0, party_nova_damage=0.0, party_sustained_damage=0.0,
            expected_rounds=0.0, expected_rounds_min=0.0, expected_rounds_max=0.0,
        )
        db.add(encounter)
        db.flush()

        refresh_party(encounter, db)
        apply_preset(encounter, lethal_preset)

        for sort_idx, spec in enumerate(MONSTERS):
            if spec.name not in monster_ids:
                continue
            db.add(SavedEncounterMonster(
                id=str(uuid.uuid4()), saved_encounter_id=encounter.id,
                monster_stat_block_id=monster_ids[spec.name], count=spec.count_in_combat, sort_order=sort_idx,
            ))

        db.commit()
        print(
            f"  OK    Created planned combat {COMBAT_NAME!r} on the {COMBAT_DIFFICULTY_PRESET!r} preset "
            f"(party HP {encounter.party_total_hp:.0f}, nova {encounter.party_nova_damage:.1f}, "
            f"sustained {encounter.party_sustained_damage:.1f})"
        )

    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def remove_demo_campaign() -> None:
    """Clean removal, in FK-safe order: the planned combat (cascades to its
    entries) and GM profile first, then the library monsters (which the
    entries had been RESTRICTing), then the campaign (cascades to
    characters, their damage sources, and their turns)."""
    _load_env()

    from ..database import get_db
    from ..models import Campaign, GMProfile, MonsterStatBlock, SavedEncounter

    db = next(get_db())
    try:
        campaign = db.query(Campaign).filter(Campaign.name == CAMPAIGN_NAME).first()
        if not campaign:
            print(f"  SKIP  Campaign {CAMPAIGN_NAME!r} not found -- nothing to remove.")
        else:
            encounter = db.query(SavedEncounter).filter(
                SavedEncounter.name == COMBAT_NAME, SavedEncounter.campaign_id == campaign.id,
            ).first()
            if encounter:
                db.delete(encounter)
                db.flush()
                print(f"  OK    Removed planned combat {COMBAT_NAME!r}")

        profile = db.query(GMProfile).filter(GMProfile.name == GM_PROFILE_NAME).first()
        if profile:
            db.delete(profile)
            db.flush()
            print(f"  OK    Removed GM profile {GM_PROFILE_NAME!r}")
        else:
            print(f"  SKIP  GM profile {GM_PROFILE_NAME!r} not found")

        removed_monsters = 0
        for spec in MONSTERS:
            monster = db.query(MonsterStatBlock).filter(
                MonsterStatBlock.name == spec.name, MonsterStatBlock.is_saved_template == True,  # noqa: E712
            ).first()
            if monster:
                db.delete(monster)
                removed_monsters += 1
        if removed_monsters:
            db.flush()
            print(f"  OK    Removed {removed_monsters} library monster(s)")
        else:
            print("  SKIP  No demo library monsters found")

        if campaign:
            db.delete(campaign)
            print(f"  OK    Removed campaign {CAMPAIGN_NAME!r} (characters removed with it)")

        db.commit()

    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    if "--remove" in sys.argv:
        print("Removing demo campaign…")
        remove_demo_campaign()
    else:
        print("Seeding demo campaign…")
        seed_demo_campaign()
    print("Done.")
