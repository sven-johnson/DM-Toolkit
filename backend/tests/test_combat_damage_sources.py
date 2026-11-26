"""Router tests for character-owned damage source and turn endpoints
(Combat Planner rework Task 3.1).
"""
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession

from app.models import Character

BASE = "/characters/{character_id}/combat"


@pytest.fixture
def character_id(db: DBSession, campaign_id: str) -> str:
    ch = Character(id=str(uuid.uuid4()), campaign_id=campaign_id, name="Tom")
    db.add(ch)
    db.commit()
    return ch.id


@pytest.fixture
def other_character_id(db: DBSession, campaign_id: str) -> str:
    ch = Character(id=str(uuid.uuid4()), campaign_id=campaign_id, name="Other")
    db.add(ch)
    db.commit()
    return ch.id


def _url(character_id: str, suffix: str) -> str:
    return BASE.format(character_id=character_id) + suffix


# ── Damage source CRUD ────────────────────────────────────────────────────────

def test_create_list_update_damage_source(client: TestClient, auth_headers, character_id):
    resp = client.post(
        _url(character_id, "/damage-sources"),
        json={"name": "Dagger", "damage_dice_count": 1, "damage_die_size": 4, "flat_modifier": 3},
        headers=auth_headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["average_damage"] == pytest.approx(5.5)
    assert body["dice_notation"] == "1d4+3"
    source_id = body["id"]

    resp = client.get(_url(character_id, "/damage-sources"), headers=auth_headers)
    assert resp.status_code == 200
    assert [s["id"] for s in resp.json()] == [source_id]

    resp = client.put(
        _url(character_id, f"/damage-sources/{source_id}"),
        json={"name": "Dagger +1", "flat_modifier": 4},
        headers=auth_headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["name"] == "Dagger +1"
    assert resp.json()["flat_modifier"] == 4
    assert resp.json()["dice_notation"] == "1d4+4"


def test_create_damage_source_duplicate_name_is_409(client: TestClient, auth_headers, character_id):
    body = {"name": "Dagger", "damage_dice_count": 1, "damage_die_size": 4}
    assert client.post(_url(character_id, "/damage-sources"), json=body, headers=auth_headers).status_code == 201
    resp = client.post(_url(character_id, "/damage-sources"), json=body, headers=auth_headers)
    assert resp.status_code == 409


def test_duplicate_damage_source_gets_unique_copy_name(client: TestClient, auth_headers, character_id):
    resp = client.post(
        _url(character_id, "/damage-sources"),
        json={"name": "Dagger", "damage_dice_count": 1, "damage_die_size": 4},
        headers=auth_headers,
    )
    source_id = resp.json()["id"]

    resp = client.post(_url(character_id, f"/damage-sources/{source_id}/duplicate"), headers=auth_headers)
    assert resp.status_code == 201
    assert resp.json()["name"] == "Dagger (copy)"

    resp = client.post(_url(character_id, f"/damage-sources/{source_id}/duplicate"), headers=auth_headers)
    assert resp.status_code == 201
    assert resp.json()["name"] == "Dagger (copy 2)"


def test_damage_source_cross_owner_rejected(
    client: TestClient, auth_headers, character_id, other_character_id
):
    resp = client.post(
        _url(character_id, "/damage-sources"),
        json={"name": "Dagger", "damage_dice_count": 1, "damage_die_size": 4},
        headers=auth_headers,
    )
    source_id = resp.json()["id"]

    # Fetching/updating/deleting it via a different character's path 404s.
    resp = client.put(
        _url(other_character_id, f"/damage-sources/{source_id}"),
        json={"name": "Hijacked"},
        headers=auth_headers,
    )
    assert resp.status_code == 404

    resp = client.delete(_url(other_character_id, f"/damage-sources/{source_id}"), headers=auth_headers)
    assert resp.status_code == 404


# ── In-use delete protection ───────────────────────────────────────────────────

def _create_source(client, auth_headers, character_id, name="Dagger"):
    resp = client.post(
        _url(character_id, "/damage-sources"),
        json={"name": name, "damage_dice_count": 1, "damage_die_size": 4, "flat_modifier": 3},
        headers=auth_headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _create_turn(client, auth_headers, character_id, turn_type="nova"):
    resp = client.post(
        _url(character_id, "/turns"),
        json={"name": "Turn", "turn_type": turn_type},
        headers=auth_headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_delete_in_use_damage_source_is_409_with_usage(client: TestClient, auth_headers, character_id):
    source = _create_source(client, auth_headers, character_id)
    turn = _create_turn(client, auth_headers, character_id)
    resp = client.post(
        _url(character_id, f"/turns/{turn['id']}/items"),
        json={"damage_source_id": source["id"], "quantity": 2},
        headers=auth_headers,
    )
    assert resp.status_code == 201, resp.text

    resp = client.delete(_url(character_id, f"/damage-sources/{source['id']}"), headers=auth_headers)
    assert resp.status_code == 409
    usage = resp.json()["detail"]["usage"]
    assert usage["turns"][0]["turn_id"] == turn["id"]
    assert usage["turns"][0]["quantity"] == 2

    resp = client.delete(
        _url(character_id, f"/damage-sources/{source['id']}?remove_from_turns=true"), headers=auth_headers
    )
    assert resp.status_code == 200

    resp = client.get(_url(character_id, f"/turns/{turn['id']}/items"), headers=auth_headers)
    assert resp.json() == []


def test_damage_source_usage_endpoint(client: TestClient, auth_headers, character_id):
    source = _create_source(client, auth_headers, character_id)
    turn = _create_turn(client, auth_headers, character_id)
    client.post(
        _url(character_id, f"/turns/{turn['id']}/items"),
        json={"damage_source_id": source["id"], "quantity": 1},
        headers=auth_headers,
    )
    resp = client.get(_url(character_id, f"/damage-sources/{source['id']}/usage"), headers=auth_headers)
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["turns"]) == 1
    assert body["saved_encounters"] == []


# ── Turn entries: source-backed and manual ────────────────────────────────────

def test_line_item_source_backed_resolves_values(client: TestClient, auth_headers, character_id):
    source = _create_source(client, auth_headers, character_id)
    turn = _create_turn(client, auth_headers, character_id)
    resp = client.post(
        _url(character_id, f"/turns/{turn['id']}/items"),
        json={"damage_source_id": source["id"], "quantity": 2},
        headers=auth_headers,
    )
    assert resp.status_code == 201, resp.text
    item = resp.json()
    assert item["name"] == "Dagger"
    assert item["average_damage"] == pytest.approx(5.5)
    assert item["quantity"] == 2
    assert item["dice_notation"] == "1d4+3"
    assert item["damage_source_id"] == source["id"]

    resp = client.get(_url(character_id, "/turns"), headers=auth_headers)
    turn_out = next(t for t in resp.json() if t["id"] == turn["id"])
    assert turn_out["turn_total"] == pytest.approx(11.0)
    assert "Dagger" in turn_out["breakdown_text"]


def test_line_item_manual_entry(client: TestClient, auth_headers, character_id):
    turn = _create_turn(client, auth_headers, character_id)
    resp = client.post(
        _url(character_id, f"/turns/{turn['id']}/items"),
        json={"name": "Fireball", "average_damage": 28.0, "dice_notation": "8d6"},
        headers=auth_headers,
    )
    assert resp.status_code == 201, resp.text
    item = resp.json()
    assert item["name"] == "Fireball"
    assert item["average_damage"] == 28.0
    assert item["quantity"] == 1
    assert item["damage_source_id"] is None


def test_line_item_rejects_neither_shape(client: TestClient, auth_headers, character_id):
    turn = _create_turn(client, auth_headers, character_id)
    resp = client.post(
        _url(character_id, f"/turns/{turn['id']}/items"),
        json={"notes": "nothing here"},
        headers=auth_headers,
    )
    assert resp.status_code == 422


def test_line_item_cross_owner_damage_source_rejected(
    client: TestClient, auth_headers, character_id, other_character_id
):
    source = _create_source(client, auth_headers, other_character_id)
    turn = _create_turn(client, auth_headers, character_id)
    resp = client.post(
        _url(character_id, f"/turns/{turn['id']}/items"),
        json={"damage_source_id": source["id"], "quantity": 1},
        headers=auth_headers,
    )
    assert resp.status_code == 400


# ── Convert manual entries ─────────────────────────────────────────────────────

def test_convert_manual_creates_dedupes_and_relinks(client: TestClient, auth_headers, character_id):
    turn = _create_turn(client, auth_headers, character_id)
    # Two manual entries sharing a name+dice (multiattack repeat) -> dedupe to one source.
    for _ in range(2):
        resp = client.post(
            _url(character_id, f"/turns/{turn['id']}/items"),
            json={"name": "Scimitar", "average_damage": 5.5, "dice_notation": "1d6+2"},
            headers=auth_headers,
        )
        assert resp.status_code == 201
    # One unparseable manual entry, left alone.
    resp = client.post(
        _url(character_id, f"/turns/{turn['id']}/items"),
        json={"name": "Special", "average_damage": 10.0, "dice_notation": "see notes"},
        headers=auth_headers,
    )
    assert resp.status_code == 201
    skipped_id = resp.json()["id"]

    resp = client.post(_url(character_id, "/turns/convert-manual"), headers=auth_headers)
    assert resp.status_code == 200, resp.text
    result = resp.json()
    assert result["created_sources"] == ["Scimitar"]
    assert len(result["converted"]) == 2
    assert result["skipped"] == [skipped_id]

    resp = client.get(_url(character_id, "/damage-sources"), headers=auth_headers)
    names = [s["name"] for s in resp.json()]
    assert names == ["Scimitar"]

    resp = client.get(_url(character_id, f"/turns/{turn['id']}/items"), headers=auth_headers)
    items = resp.json()
    scimitar_items = [i for i in items if i["name"] == "Scimitar"]
    assert len(scimitar_items) == 2
    assert all(i["quantity"] == 1 for i in scimitar_items)


def test_convert_manual_reuses_existing_source_by_name(client: TestClient, auth_headers, character_id):
    existing = _create_source(client, auth_headers, character_id, name="Scimitar")
    turn = _create_turn(client, auth_headers, character_id)
    client.post(
        _url(character_id, f"/turns/{turn['id']}/items"),
        json={"name": "Scimitar", "average_damage": 5.5, "dice_notation": "1d6+2"},
        headers=auth_headers,
    )
    resp = client.post(_url(character_id, "/turns/convert-manual"), headers=auth_headers)
    assert resp.status_code == 200
    result = resp.json()
    assert result["created_sources"] == []

    resp = client.get(_url(character_id, "/damage-sources"), headers=auth_headers)
    assert len(resp.json()) == 1
    assert resp.json()[0]["id"] == existing["id"]
