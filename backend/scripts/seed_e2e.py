"""Reset the e2e test database to a known seeded state.

Run with DATABASE_URL pointed at the e2e MySQL instance (see
e2e/playwright.config.ts, which chains this into the backend
webServer's start command, after migrations and before uvicorn, so
every e2e run starts from this exact state). Drops and recreates all
tables from
the current SQLAlchemy models (equivalent to being at the latest
Alembic migration) rather than going through Alembic, since this is a
full reset, not an incremental upgrade. Because that bypasses Alembic
entirely, it also bypasses the data a couple of migrations insert
(combat role archetypes, encounter templates) -- _seed_reference_data
puts that back so the e2e DB matches what `alembic upgrade head` alone
would have produced.
"""

import os
import sys
import uuid

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from argon2 import PasswordHasher

from app.database import Base, _get_engine
from app.models import (
    Campaign,
    CampaignMember,
    CombatRoleArchetype,
    EncounterTemplate,
    EncounterTemplateSlot,
    User,
)
from app.utils import normalize_email

SEED_PASSWORD = "password123"

# Mirrors alembic/versions/0011_archetypes.py's combat_role_archetypes seed
# data. Base.metadata.create_all() below only creates the schema -- it skips
# the data a real `alembic upgrade head` inserts as part of that migration,
# so this reset needs its own copy to put the e2e DB in the same state a
# real deployment would be in. Keep in sync with that migration by hand.
# (name, description, action_weight, hp_share_tier, ac_profile, damage_profile,
#  is_boss_eligible, is_minion, default_attack_count, preferred_conditions)
_COMBAT_ROLES = [
    ("Bruiser", "Heavy melee fighter dealing sustained high damage while absorbing punishment.",
     1.0, "high", "medium", "high", False, False, 2, ["grappled", "prone"]),
    ("Skirmisher", "Mobile combatant using hit-and-run tactics, flanking, and mobility to maximize damage.",
     0.9, "medium", "medium", "medium", False, False, 2, ["frightened"]),
    ("Tank", "Defensive frontliner absorbing damage and protecting allies with high armor and HP.",
     0.6, "very_high", "high", "low", False, False, 1, ["grappled", "restrained"]),
    ("Archer", "Ranged attacker delivering consistent damage from a safe distance.",
     1.0, "medium", "medium_low", "medium", False, False, 2, ["frightened"]),
    ("Caster", "Spellcaster dealing burst damage or applying powerful magical effects.",
     1.2, "low", "low", "high", False, False, 1, ["blinded", "stunned"]),
    ("Controller", "Tactical combatant focused on imposing conditions and disrupting the battlefield.",
     1.1, "medium", "medium", "low", False, False, 1, ["restrained", "stunned", "incapacitated", "frightened"]),
    ("Assassin", "Burst-damage specialist striking from hiding to deal massive single-target damage.",
     1.3, "low", "medium", "very_high", False, False, 1, ["blinded", "poisoned"]),
    ("Support", "Enabler role providing healing, buffs, or debuffs rather than direct damage.",
     0.5, "medium", "medium_low", "very_low", False, False, 1, ["charmed"]),
    ("Minion", "Individually weak fodder creature fighting in packs to overwhelm through numbers.",
     0.3, "very_low", "low", "low", False, True, 1, []),
    ("Boss", "Apex predator with legendary actions, lair effects, and overwhelming presence.",
     3.0, "very_high", "medium_high", "very_high", True, False, 3, ["frightened", "stunned"]),
    ("Elite", "Lieutenant-tier creature with boss-like toughness but operating within normal action economy.",
     1.8, "high", "medium_high", "high", True, False, 2, ["grappled", "frightened"]),
]

# Mirrors alembic/versions/0012_encounter_composition.py's encounter_templates
# seed data (same reason/caveat as _COMBAT_ROLES above).
# (template_name, description, slots), slots: (role_name, default_count, is_required, sort_order)
_ENCOUNTER_TEMPLATES = [
    ("Simple Skirmish", "A straightforward combat encounter with a small group of similar enemies.",
     [("Bruiser", 2, True, 0), ("Skirmisher", 1, False, 1)]),
    ("Elite Squad", "A coordinated group of elite enemies including support and ranged units.",
     [("Elite", 2, True, 0), ("Archer", 1, False, 1), ("Support", 1, False, 2)]),
    ("Boss Fight", "A climactic encounter dominated by a powerful boss with supporting minions.",
     [("Boss", 1, True, 0), ("Minion", 4, False, 1), ("Support", 1, False, 2)]),
    ("Ambush", "Enemies strike from hidden positions; assassins and skirmishers take the lead.",
     [("Assassin", 2, True, 0), ("Skirmisher", 2, False, 1), ("Controller", 1, False, 2)]),
    ("Wave Assault", "Enemies attack in waves — minions lead, with elites and bruisers following.",
     [("Minion", 6, True, 0), ("Bruiser", 2, False, 1), ("Elite", 1, False, 2)]),
    ("Guardian Encounter", "A powerful guardian defends a location, supported by heavy frontliners.",
     [("Tank", 1, True, 0), ("Elite", 1, True, 1), ("Bruiser", 2, False, 2)]),
    ("Horde", "An overwhelming swarm of weaker enemies relying on sheer numbers.",
     [("Minion", 8, True, 0), ("Bruiser", 2, False, 1)]),
    ("Hunt", "Predatory enemies isolate and target individual party members.",
     [("Assassin", 1, True, 0), ("Skirmisher", 2, False, 1), ("Controller", 1, False, 2)]),
]


def _seed_reference_data(db) -> None:
    role_ids: dict[str, str] = {}
    for (name, desc, action_weight, hp_tier, ac_profile, damage_profile,
         boss_eligible, is_minion, atk_count, pref_conditions) in _COMBAT_ROLES:
        role = CombatRoleArchetype(
            id=str(uuid.uuid4()), name=name, description=desc, action_weight=action_weight,
            hp_share_tier=hp_tier, ac_profile=ac_profile, damage_profile=damage_profile,
            is_boss_eligible=boss_eligible, is_minion=is_minion, default_attack_count=atk_count,
            preferred_conditions=pref_conditions,
        )
        db.add(role)
        role_ids[name] = role.id
    db.flush()

    for template_name, description, slots in _ENCOUNTER_TEMPLATES:
        template = EncounterTemplate(id=str(uuid.uuid4()), name=template_name, description=description)
        db.add(template)
        db.flush()
        for role_name, default_count, is_required, sort_order in slots:
            db.add(EncounterTemplateSlot(
                id=str(uuid.uuid4()), encounter_template_id=template.id,
                combat_role_archetype_id=role_ids[role_name],
                default_count=default_count, is_required=is_required, sort_order=sort_order,
            ))
    db.flush()


def main() -> None:
    engine, session_factory = _get_engine()
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)

    ph = PasswordHasher()
    db = session_factory()
    try:
        _seed_reference_data(db)

        admin = User(
            id=str(uuid.uuid4()),
            username="e2e_admin",
            email=normalize_email("e2e_admin@example.com"),
            hashed_password=ph.hash(SEED_PASSWORD),
            is_admin=True,
        )
        gm = User(
            id=str(uuid.uuid4()),
            username="e2e_gm",
            email=normalize_email("e2e_gm@example.com"),
            hashed_password=ph.hash(SEED_PASSWORD),
            is_admin=False,
        )
        nonmember = User(
            id=str(uuid.uuid4()),
            username="e2e_nonmember",
            email=normalize_email("e2e_nonmember@example.com"),
            hashed_password=ph.hash(SEED_PASSWORD),
            is_admin=False,
        )
        nonmember2 = User(
            id=str(uuid.uuid4()),
            username="e2e_nonmember2",
            email=normalize_email("e2e_nonmember2@example.com"),
            hashed_password=ph.hash(SEED_PASSWORD),
            is_admin=False,
        )
        db.add_all([admin, gm, nonmember, nonmember2])
        db.flush()

        campaign = Campaign(id=str(uuid.uuid4()), name="E2E Campaign")
        db.add(campaign)
        db.flush()
        db.add(
            CampaignMember(
                id=str(uuid.uuid4()),
                user_id=gm.id,
                campaign_id=campaign.id,
                role="owner",
            )
        )
        db.commit()

        print(f"SEEDED campaign_id={campaign.id}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
