"""Router tests for monster-owned damage source and turn endpoints
(Combat Planner rework Task 3.1).
"""
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession

from app.models import CombatRoleArchetype, MonsterStatBlock, SavedEncounter, SavedEncounterMonster

BASE = "/monster-factory/monsters/{monster_id}"


@pytest.fixture
def combat_role_id(db: DBSession) -> str:
    role = CombatRoleArchetype(
        id=str(uuid.uuid4()), name=f"Role-{uuid.uuid4()}", action_weight=1.0,
        hp_share_tier="medium", ac_profile="medium", damage_profile="medium",
    )
    db.add(role)
    db.commit()
    return role.id


def _make_monster(db: DBSession, combat_role_id: str) -> str:
    monster = MonsterStatBlock(
        id=str(uuid.uuid4()), name="Goblin", combat_role_archetype_id=combat_role_id,
        level_tier=1, hp=10, ac=13, attack_bonus=4, save_dc=12,
    )
    db.add(monster)
    db.commit()
    return monster.id


@pytest.fixture
def monster_id(db: DBSession, combat_role_id: str) -> str:
    return _make_monster(db, combat_role_id)


@pytest.fixture
def other_monster_id(db: DBSession, combat_role_id: str) -> str:
    return _make_monster(db, combat_role_id)


def _url(monster_id: str, suffix: str) -> str:
    return BASE.format(monster_id=monster_id) + suffix


def _create_source(client, monster_id, name="Bite"):
    resp = client.post(
        _url(monster_id, "/damage-sources"),
        json={"name": name, "damage_dice_count": 1, "damage_die_size": 6, "flat_modifier": 2},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _create_turn(client, monster_id, turn_type="standard"):
    resp = client.post(_url(monster_id, "/turns"), json={"name": "Turn", "turn_type": turn_type})
    assert resp.status_code == 201, resp.text
    return resp.json()


# ── Damage source CRUD ────────────────────────────────────────────────────────

def test_create_list_update_monster_damage_source(client: TestClient, monster_id):
    source = _create_source(client, monster_id)
    assert source["average_damage"] == pytest.approx(5.5)

    resp = client.get(_url(monster_id, "/damage-sources"))
    assert [s["id"] for s in resp.json()] == [source["id"]]

    resp = client.put(_url(monster_id, f"/damage-sources/{source['id']}"), json={"name": "Claw"})
    assert resp.status_code == 200
    assert resp.json()["name"] == "Claw"


def test_monster_damage_source_duplicate_name_conflict(client: TestClient, monster_id):
    body = {"name": "Bite", "damage_dice_count": 1, "damage_die_size": 6}
    assert client.post(_url(monster_id, "/damage-sources"), json=body).status_code == 201
    resp = client.post(_url(monster_id, "/damage-sources"), json=body)
    assert resp.status_code == 409


def test_monster_damage_source_cross_owner_rejected(client: TestClient, monster_id, other_monster_id):
    source = _create_source(client, monster_id)
    resp = client.put(_url(other_monster_id, f"/damage-sources/{source['id']}"), json={"name": "Hijacked"})
    assert resp.status_code == 404


def test_duplicate_monster_damage_source_unique_name(client: TestClient, monster_id):
    source = _create_source(client, monster_id)
    resp = client.post(_url(monster_id, f"/damage-sources/{source['id']}/duplicate"))
    assert resp.status_code == 201
    assert resp.json()["name"] == "Bite (copy)"


# ── In-use delete protection (turns + saved encounters) ───────────────────────

def test_delete_in_use_monster_source_is_409_then_removable(client: TestClient, db, monster_id):
    source = _create_source(client, monster_id)
    turn = _create_turn(client, monster_id)
    resp = client.post(
        _url(monster_id, f"/turns/{turn['id']}/items"),
        json={"damage_source_id": source["id"], "quantity": 1},
    )
    assert resp.status_code == 201, resp.text

    resp = client.delete(_url(monster_id, f"/damage-sources/{source['id']}"))
    assert resp.status_code == 409

    resp = client.delete(_url(monster_id, f"/damage-sources/{source['id']}?remove_from_turns=true"))
    assert resp.status_code == 200


def test_monster_damage_source_usage_lists_saved_encounters(client: TestClient, db: DBSession, monster_id):
    source = _create_source(client, monster_id)

    encounter = SavedEncounter(
        id=str(uuid.uuid4()), name="Goblin Ambush", difficulty="medium",
        party_size=4, party_avg_level=3, party_avg_hp=30.0, party_total_hp=120.0,
        party_lowest_hp=25, party_avg_ac=14.0, party_nova_damage=50.0, party_sustained_damage=20.0,
        expected_rounds=3.0, expected_rounds_min=2.0, expected_rounds_max=4.0,
    )
    db.add(encounter)
    db.flush()
    db.add(SavedEncounterMonster(
        id=str(uuid.uuid4()), saved_encounter_id=encounter.id, monster_stat_block_id=monster_id,
    ))
    db.commit()

    resp = client.get(_url(monster_id, f"/damage-sources/{source['id']}/usage"))
    assert resp.status_code == 200
    body = resp.json()
    assert body["saved_encounters"] == [{"encounter_id": encounter.id, "name": "Goblin Ambush"}]


# ── Turns and line items ──────────────────────────────────────────────────────

def test_monster_turn_primary_enforcement(client: TestClient, monster_id):
    first = client.post(
        _url(monster_id, "/turns"), json={"name": "A", "turn_type": "standard", "is_primary": True}
    ).json()
    second = client.post(
        _url(monster_id, "/turns"), json={"name": "B", "turn_type": "standard", "is_primary": True}
    ).json()

    turns = client.get(_url(monster_id, "/turns")).json()
    primary_ids = [t["id"] for t in turns if t["is_primary"]]
    assert primary_ids == [second["id"]]
    assert first["id"] != second["id"]


def test_monster_line_item_source_backed_and_manual(client: TestClient, monster_id):
    source = _create_source(client, monster_id)
    turn = _create_turn(client, monster_id)

    resp = client.post(
        _url(monster_id, f"/turns/{turn['id']}/items"),
        json={"damage_source_id": source["id"], "quantity": 2},
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["average_damage"] == pytest.approx(5.5)
    assert resp.json()["quantity"] == 2
    assert resp.json()["damage_source_id"] == source["id"]

    resp = client.post(
        _url(monster_id, f"/turns/{turn['id']}/items"),
        json={"name": "Breath", "average_damage": 15.0, "dice_notation": "4d6"},
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["damage_source_id"] is None

    resp = client.get(_url(monster_id, "/turns"))
    turn_out = next(t for t in resp.json() if t["id"] == turn["id"])
    assert turn_out["turn_total"] == pytest.approx(26.0)


def test_monster_line_item_cross_owner_source_rejected(client: TestClient, monster_id, other_monster_id):
    source = _create_source(client, other_monster_id)
    turn = _create_turn(client, monster_id)
    resp = client.post(
        _url(monster_id, f"/turns/{turn['id']}/items"),
        json={"damage_source_id": source["id"], "quantity": 1},
    )
    assert resp.status_code == 400


# ── Convert manual entries ─────────────────────────────────────────────────────

def test_monster_convert_manual_creates_dedupes_and_relinks(client: TestClient, monster_id):
    turn = _create_turn(client, monster_id)
    for _ in range(2):
        resp = client.post(
            _url(monster_id, f"/turns/{turn['id']}/items"),
            json={"name": "Claw", "average_damage": 4.5, "dice_notation": "1d6+1"},
        )
        assert resp.status_code == 201
    resp = client.post(
        _url(monster_id, f"/turns/{turn['id']}/items"),
        json={"name": "Special", "average_damage": 10.0, "dice_notation": "see notes"},
    )
    assert resp.status_code == 201
    skipped_id = resp.json()["id"]

    resp = client.post(_url(monster_id, "/turns/convert-manual"))
    assert resp.status_code == 200, resp.text
    result = resp.json()
    assert result["created_sources"] == ["Claw"]
    assert len(result["converted"]) == 2
    assert result["skipped"] == [skipped_id]

    resp = client.get(_url(monster_id, "/damage-sources"))
    assert [s["name"] for s in resp.json()] == ["Claw"]

    resp = client.get(_url(monster_id, f"/turns/{turn['id']}/items"))
    claw_items = [i for i in resp.json() if i["name"] == "Claw"]
    assert len(claw_items) == 2
    assert all(i["quantity"] == 1 and i["damage_source_id"] is not None for i in claw_items)


def test_monster_convert_manual_does_not_cross_owners(client: TestClient, monster_id, other_monster_id):
    turn = _create_turn(client, monster_id)
    client.post(
        _url(monster_id, f"/turns/{turn['id']}/items"),
        json={"name": "Claw", "average_damage": 4.5, "dice_notation": "1d6+1"},
    )
    other_turn = _create_turn(client, other_monster_id)
    client.post(
        _url(other_monster_id, f"/turns/{other_turn['id']}/items"),
        json={"name": "Claw", "average_damage": 9.0, "dice_notation": "2d6+2"},
    )

    resp = client.post(_url(monster_id, "/turns/convert-manual"))
    assert resp.status_code == 200
    assert resp.json()["created_sources"] == ["Claw"]

    # The other monster's manual entry is untouched by this call.
    resp = client.get(_url(other_monster_id, f"/turns/{other_turn['id']}/items"))
    assert resp.json()[0]["damage_source_id"] is None


def test_monster_convert_manual_not_found(client: TestClient):
    resp = client.post(_url("does-not-exist", "/turns/convert-manual"))
    assert resp.status_code == 404
