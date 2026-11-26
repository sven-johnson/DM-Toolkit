"""Router tests for the monster library endpoints (Combat Planner rework
Task 3.2): list/create/detail/update/delete/duplicate/save-to-library/image,
and the derived actions text generator.
"""
import io
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession

from app.models import CombatRoleArchetype, CreatureArchetype, MonsterStatBlock, SavedEncounter, SavedEncounterMonster
from app.monster_factory.calculators.derived_actions import (
    DerivedActionSource,
    DerivedActionTurnEntry,
    build_derived_actions_text,
)

BASE = "/monster-factory/monsters"


@pytest.fixture
def combat_role_id(db: DBSession) -> str:
    role = CombatRoleArchetype(
        id=str(uuid.uuid4()), name=f"Role-{uuid.uuid4()}", action_weight=1.0,
        hp_share_tier="medium", ac_profile="medium", damage_profile="medium",
    )
    db.add(role)
    db.commit()
    return role.id


def _create_body(**overrides) -> dict:
    body = {"name": "Goblin", "hp": 10, "ac": 13, "attack_bonus": 4}
    body.update(overrides)
    return body


# ── Create ─────────────────────────────────────────────────────────────────────

def test_create_without_role_uses_custom_placeholder(client: TestClient, db: DBSession):
    resp = client.post(BASE, json=_create_body())
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["is_saved_template"] is True
    assert body["origin"] == "manual"
    assert body["derived_actions_text"] == ""
    role = db.query(CombatRoleArchetype).filter(CombatRoleArchetype.id == body["combat_role_archetype_id"]).first()
    assert role.name == "Custom"

    # A second monster created without a role reuses the same placeholder.
    resp2 = client.post(BASE, json=_create_body(name="Goblin 2"))
    assert resp2.json()["combat_role_archetype_id"] == body["combat_role_archetype_id"]


def test_create_with_explicit_role(client: TestClient, combat_role_id: str):
    resp = client.post(BASE, json=_create_body(combat_role_archetype_id=combat_role_id))
    assert resp.status_code == 201
    assert resp.json()["combat_role_archetype_id"] == combat_role_id


def test_create_rejects_unknown_role(client: TestClient):
    resp = client.post(BASE, json=_create_body(combat_role_archetype_id=str(uuid.uuid4())))
    assert resp.status_code == 404


def test_create_rejects_unknown_creature_archetype(client: TestClient):
    resp = client.post(BASE, json=_create_body(creature_archetype_id=str(uuid.uuid4())))
    assert resp.status_code == 404


def test_create_with_legendary_and_lair_text(client: TestClient):
    resp = client.post(BASE, json=_create_body(
        legendary_actions=[{"name": "Detect", "description": "The lich can sense magic."}],
        lair_actions=[{"name": "Tremor", "description": "The ground shakes."}],
        tags=["Boss Monster", "undead"],
    ))
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["has_legendary_actions"] is True
    assert body["legendary_actions"] == [{"name": "Detect", "description": "The lich can sense magic."}]
    assert body["has_lair_actions"] is True
    assert body["tags"] == ["boss-monster", "undead"]


# ── List: search, tag filter, include_local, pagination ───────────────────────

def test_list_defaults_to_library_only(client: TestClient, db: DBSession, combat_role_id: str):
    db.add(MonsterStatBlock(
        id=str(uuid.uuid4()), name="Local Only", combat_role_archetype_id=combat_role_id,
        level_tier=1, hp=5, ac=10, attack_bonus=1, save_dc=10, is_saved_template=False,
    ))
    db.commit()
    client.post(BASE, json=_create_body(name="Library Monster"))

    resp = client.get(BASE)
    names = [m["name"] for m in resp.json()["items"]]
    assert "Library Monster" in names
    assert "Local Only" not in names

    resp = client.get(BASE, params={"include_local": True})
    names = [m["name"] for m in resp.json()["items"]]
    assert "Local Only" in names


def test_list_search_by_name(client: TestClient):
    client.post(BASE, json=_create_body(name="Fire Giant"))
    client.post(BASE, json=_create_body(name="Frost Giant"))
    client.post(BASE, json=_create_body(name="Goblin"))

    resp = client.get(BASE, params={"q": "giant"})
    names = {m["name"] for m in resp.json()["items"]}
    assert names == {"Fire Giant", "Frost Giant"}


def test_list_filter_by_tag(client: TestClient):
    client.post(BASE, json=_create_body(name="Tagged", tags=["glass cannon"]))
    client.post(BASE, json=_create_body(name="Untagged"))

    resp = client.get(BASE, params={"tag": "Glass Cannon"})
    names = {m["name"] for m in resp.json()["items"]}
    assert names == {"Tagged"}


def test_list_includes_damage_per_round(client: TestClient):
    created = client.post(BASE, json=_create_body(name="Striker")).json()
    monster_id = created["id"]
    source = client.post(f"{BASE}/{monster_id}/damage-sources", json={
        "name": "Claw", "damage_dice_count": 1, "damage_die_size": 6, "flat_modifier": 2,
    }).json()
    turn = client.post(f"{BASE}/{monster_id}/turns", json={
        "name": "Standard", "turn_type": "standard", "is_primary": True,
    }).json()
    client.post(f"{BASE}/{monster_id}/turns/{turn['id']}/items", json={
        "damage_source_id": source["id"], "quantity": 2,
    })

    client.post(BASE, json=_create_body(name="No Turn Yet"))

    items = {m["name"]: m for m in client.get(BASE).json()["items"]}
    assert items["Striker"]["damage_per_round"] == pytest.approx(11.0)
    assert items["No Turn Yet"]["damage_per_round"] is None


def test_list_pagination(client: TestClient):
    for i in range(5):
        client.post(BASE, json=_create_body(name=f"Mon {i}"))

    resp = client.get(BASE, params={"page": 1, "per_page": 2})
    body = resp.json()
    assert len(body["items"]) == 2
    assert body["total"] == 5
    assert body["page"] == 1
    assert body["per_page"] == 2

    resp = client.get(BASE, params={"per_page": 101})
    assert resp.status_code == 422


# ── Detail, update, delete ─────────────────────────────────────────────────────

def test_get_detail_not_found(client: TestClient):
    resp = client.get(f"{BASE}/{uuid.uuid4()}")
    assert resp.status_code == 404


def test_update_partial(client: TestClient):
    created = client.post(BASE, json=_create_body(name="Orc", notes="Original")).json()
    resp = client.put(f"{BASE}/{created['id']}", json={"name": "Orc Chieftain"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["name"] == "Orc Chieftain"
    assert body["notes"] == "Original"  # untouched field preserved


def test_update_clears_legendary_actions_when_explicitly_set_empty(client: TestClient):
    created = client.post(BASE, json=_create_body(
        legendary_actions=[{"name": "Bite", "description": "x"}]
    )).json()
    assert created["has_legendary_actions"] is True

    resp = client.put(f"{BASE}/{created['id']}", json={"legendary_actions": []})
    assert resp.status_code == 200
    assert resp.json()["has_legendary_actions"] is False
    assert resp.json()["legendary_actions"] is None


def test_delete_blocked_when_referenced_by_planned_combat(client: TestClient, db: DBSession):
    created = client.post(BASE, json=_create_body(name="Referenced")).json()
    encounter = SavedEncounter(
        id=str(uuid.uuid4()), name="Ambush", difficulty="medium",
        party_size=4, party_avg_level=3, party_avg_hp=30.0, party_total_hp=120.0,
        party_lowest_hp=25, party_avg_ac=14.0, party_nova_damage=50.0, party_sustained_damage=20.0,
        expected_rounds=3.0, expected_rounds_min=2.0, expected_rounds_max=4.0,
    )
    db.add(encounter)
    db.flush()
    db.add(SavedEncounterMonster(
        id=str(uuid.uuid4()), saved_encounter_id=encounter.id, monster_stat_block_id=created["id"],
    ))
    db.commit()

    resp = client.delete(f"{BASE}/{created['id']}")
    assert resp.status_code == 409
    assert resp.json()["usage"] == [{"encounter_id": encounter.id, "name": "Ambush"}]


def test_delete_unreferenced_monster_succeeds(client: TestClient):
    created = client.post(BASE, json=_create_body(name="Unreferenced")).json()
    resp = client.delete(f"{BASE}/{created['id']}")
    assert resp.status_code == 200
    assert client.get(f"{BASE}/{created['id']}").status_code == 404


# ── Duplicate ───────────────────────────────────────────────────────────────────

def test_duplicate_copies_damage_sources_and_turns(client: TestClient):
    created = client.post(BASE, json=_create_body(name="Ogre")).json()
    monster_id = created["id"]
    source = client.post(f"{BASE}/{monster_id}/damage-sources", json={
        "name": "Greatclub", "damage_dice_count": 2, "damage_die_size": 8, "flat_modifier": 4,
    }).json()
    turn = client.post(f"{BASE}/{monster_id}/turns", json={
        "name": "Standard", "turn_type": "standard", "is_primary": True,
    }).json()
    client.post(f"{BASE}/{monster_id}/turns/{turn['id']}/items", json={
        "damage_source_id": source["id"], "quantity": 2,
    })

    resp = client.post(f"{BASE}/{monster_id}/duplicate")
    assert resp.status_code == 201, resp.text
    copy = resp.json()
    assert copy["name"] == "Ogre (copy)"
    assert copy["id"] != monster_id

    copy_sources = client.get(f"{BASE}/{copy['id']}/damage-sources").json()
    assert len(copy_sources) == 1
    assert copy_sources[0]["id"] != source["id"]
    assert copy_sources[0]["name"] == "Greatclub"

    copy_turns = client.get(f"{BASE}/{copy['id']}/turns").json()
    assert len(copy_turns) == 1
    assert copy_turns[0]["turn_total"] == pytest.approx(26.0)
    # The copy's line item resolves correctly through its own damage source, not the original's.
    copy_items = client.get(f"{BASE}/{copy['id']}/turns/{copy_turns[0]['id']}/items").json()
    assert copy_items[0]["name"] == "Greatclub"
    assert copy_items[0]["quantity"] == 2


# ── Save to library ──────────────────────────────────────────────────────────

def test_save_to_library_sets_flag(client: TestClient, db: DBSession, combat_role_id: str):
    monster = MonsterStatBlock(
        id=str(uuid.uuid4()), name="Combat Local", combat_role_archetype_id=combat_role_id,
        level_tier=1, hp=5, ac=10, attack_bonus=1, save_dc=10, is_saved_template=False,
    )
    db.add(monster)
    db.commit()

    resp = client.post(f"{BASE}/{monster.id}/save-to-library")
    assert resp.status_code == 200
    assert resp.json()["is_saved_template"] is True


# ── Image upload ──────────────────────────────────────────────────────────────

def test_image_upload_not_found(client: TestClient):
    resp = client.post(
        f"{BASE}/{uuid.uuid4()}/image",
        files={"file": ("x.png", io.BytesIO(b"data"), "image/png")},
    )
    assert resp.status_code == 404


def test_image_upload_rejects_bad_content_type(client: TestClient):
    created = client.post(BASE, json=_create_body()).json()
    resp = client.post(
        f"{BASE}/{created['id']}/image",
        files={"file": ("x.txt", io.BytesIO(b"data"), "text/plain")},
    )
    assert resp.status_code == 415


def test_image_upload_sets_image_url(client: TestClient, monkeypatch):
    import app.routers.monster_factory as mf

    monkeypatch.setattr(mf.r2, "upload_file", lambda *a, **k: "monsters/fake.png")
    monkeypatch.setenv("R2_PUBLIC_URL", "https://cdn.example.com")

    created = client.post(BASE, json=_create_body()).json()
    resp = client.post(
        f"{BASE}/{created['id']}/image",
        files={"file": ("x.png", io.BytesIO(b"data"), "image/png")},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["image_url"] == "https://cdn.example.com/monsters/fake.png"

    detail = client.get(f"{BASE}/{created['id']}").json()
    assert detail["image_url"] == "https://cdn.example.com/monsters/fake.png"


# ── Derived actions text (pure function) ───────────────────────────────────────

def test_derived_actions_text_single_melee_source():
    text = build_derived_actions_text(
        monster_name="Goblin",
        monster_attack_bonus=4,
        damage_sources=[
            DerivedActionSource(
                name="Scimitar", kind="melee", range_text="reach 5 ft.", attack_bonus=4,
                damage_type="slashing", average_damage=5.5, dice_notation="1d6+2",
            ),
        ],
    )
    assert text == "Scimitar. Melee Attack: +4 to hit, reach 5 ft.. Hit: 5.5 (1d6+2) slashing damage."


def test_derived_actions_text_ranged_falls_back_to_monster_attack_bonus():
    text = build_derived_actions_text(
        monster_name="Goblin",
        monster_attack_bonus=4,
        damage_sources=[
            DerivedActionSource(
                name="Shortbow", kind="ranged", range_text="range 80/320 ft.", attack_bonus=None,
                damage_type="piercing", average_damage=5.5, dice_notation="1d6+2",
            ),
        ],
    )
    assert "Ranged Attack: +4 to hit, range 80/320 ft." in text


def test_derived_actions_text_save_based_source():
    text = build_derived_actions_text(
        monster_name="Lich",
        monster_attack_bonus=0,
        damage_sources=[
            DerivedActionSource(
                name="Fire Bolt", save_dc=16, save_ability="Dexterity",
                damage_type="fire", average_damage=10.5, dice_notation="3d6",
            ),
        ],
    )
    assert text == "Fire Bolt. Dexterity Saving Throw: DC 16. Hit: 10.5 (3d6) fire damage."


def test_derived_actions_text_multiattack_line_for_multi_source_monster():
    text = build_derived_actions_text(
        monster_name="Tom",
        monster_attack_bonus=5,
        damage_sources=[
            DerivedActionSource(name="Dagger", kind="melee", attack_bonus=5, damage_type="piercing",
                                 average_damage=6.5, dice_notation="1d4+4"),
            DerivedActionSource(name="Offhand", kind="melee", attack_bonus=5, damage_type="piercing",
                                 average_damage=6.5, dice_notation="1d4+4"),
        ],
        primary_turn_entries=[
            DerivedActionTurnEntry(name="Dagger", quantity=2),
            DerivedActionTurnEntry(name="Offhand", quantity=1),
        ],
    )
    lines = text.split("\n")
    assert lines[0] == "The Tom makes 3 attacks: 2 Dagger, 1 Offhand."
    assert lines[1].startswith("Dagger.")


def test_derived_actions_text_no_multiattack_line_when_quantity_is_one():
    text = build_derived_actions_text(
        monster_name="Goblin",
        monster_attack_bonus=4,
        damage_sources=[
            DerivedActionSource(name="Scimitar", kind="melee", attack_bonus=4, damage_type="slashing",
                                 average_damage=5.5, dice_notation="1d6+2"),
        ],
        primary_turn_entries=[DerivedActionTurnEntry(name="Scimitar", quantity=1)],
    )
    assert not text.startswith("The Goblin makes")


def test_detail_includes_multiattack_derived_text(client: TestClient):
    created = client.post(BASE, json=_create_body(name="Bandit", attack_bonus=3)).json()
    monster_id = created["id"]
    claw = client.post(f"{BASE}/{monster_id}/damage-sources", json={
        "name": "Claw", "damage_dice_count": 1, "damage_die_size": 6, "flat_modifier": 2,
        "kind": "melee", "damage_type": "slashing",
    }).json()
    bite = client.post(f"{BASE}/{monster_id}/damage-sources", json={
        "name": "Bite", "damage_dice_count": 1, "damage_die_size": 8, "flat_modifier": 2,
        "kind": "melee", "damage_type": "piercing",
    }).json()
    turn = client.post(f"{BASE}/{monster_id}/turns", json={
        "name": "Standard", "turn_type": "standard", "is_primary": True,
    }).json()
    client.post(f"{BASE}/{monster_id}/turns/{turn['id']}/items", json={
        "damage_source_id": claw["id"], "quantity": 2,
    })
    client.post(f"{BASE}/{monster_id}/turns/{turn['id']}/items", json={
        "damage_source_id": bite["id"], "quantity": 1,
    })

    detail = client.get(f"{BASE}/{monster_id}").json()
    assert detail["derived_actions_text"].split("\n")[0] == "The Bandit makes 3 attacks: 2 Claw, 1 Bite."
    assert detail["primary_turn"]["turn_total"] == pytest.approx(5.5 * 2 + 6.5)
    assert detail["damage_per_round"] == pytest.approx(5.5 * 2 + 6.5)
