"""VTT export tests (Combat Planner rework Task 5.3)."""
import hashlib
import io
import uuid
import zipfile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession

from app.models import CombatRoleArchetype, MonsterStatBlock

MF = "/monster-factory"


@pytest.fixture
def combat_role_id(db: DBSession) -> str:
    role = CombatRoleArchetype(
        id=str(uuid.uuid4()), name=f"Role-{uuid.uuid4()}", action_weight=1.0,
        hp_share_tier="medium", ac_profile="medium", damage_profile="medium",
    )
    db.add(role)
    db.commit()
    return role.id


def _create_monster(client: TestClient, combat_role_id: str, **overrides) -> dict:
    body = {"name": "Bandit", "hp": 20, "ac": 14, "attack_bonus": 3, "combat_role_archetype_id": combat_role_id}
    body.update(overrides)
    resp = client.post(f"{MF}/monsters", json=body)
    assert resp.status_code == 201, resp.text
    return resp.json()


def _create_encounter(client: TestClient, **extra) -> dict:
    resp = client.post(f"{MF}/encounters", json={"name": "Test Combat", **extra})
    assert resp.status_code == 201, resp.text
    return resp.json()


def _add_entry(client: TestClient, encounter_id: str, monster_id: str, **overrides) -> dict:
    resp = client.post(f"{MF}/encounters/{encounter_id}/entries", json={
        "monster_stat_block_id": monster_id, **overrides,
    })
    assert resp.status_code == 201, resp.text
    return resp.json()["entry"]


def test_export_contains_effective_values_and_no_party_data(client: TestClient, combat_role_id: str):
    monster = _create_monster(client, combat_role_id, hp=20, ac=14, attack_bonus=3, notes="Flavor text", tags=["goblinoid"])
    encounter = _create_encounter(client)
    entry = _add_entry(
        client, encounter["id"], monster["id"],
        count=3, hp_each=40, ac_override=18, attack_bonus_override=7, name_override="Bandit Captain",
    )

    resp = client.get(f"{MF}/encounters/{encounter['id']}/export/vtt")
    assert resp.status_code == 200, resp.text
    body = resp.json()

    assert body["schema_version"] == "dmtoolkit.planned_combat.v1"
    assert set(body.keys()) == {"schema_version", "combat", "monsters"}
    assert "party" not in body["combat"]

    assert body["combat"]["id"] == encounter["id"]
    assert body["combat"]["notes"] is None  # not opted in
    assert len(body["monsters"]) == 1
    m = body["monsters"][0]
    assert m["entry_id"] == entry["id"]
    assert m["external_id"] == monster["external_id"]
    assert m["name"] == "Bandit Captain"
    assert m["count"] == 3
    assert m["hp_each"] == 40
    assert m["ac"] == 18
    assert m["attack_bonus"] == 7
    assert m["tags"] == ["goblinoid"]
    assert m["notes"] == "Flavor text"
    assert m["image"] is None


def test_export_include_notes_opt_in(client: TestClient, combat_role_id: str):
    monster = _create_monster(client, combat_role_id)
    encounter = _create_encounter(client)
    client.put(f"{MF}/encounters/{encounter['id']}", json={"notes": "Secret DM plan"})
    _add_entry(client, encounter["id"], monster["id"])

    default_resp = client.get(f"{MF}/encounters/{encounter['id']}/export/vtt")
    assert default_resp.json()["combat"]["notes"] is None

    opted_in_resp = client.get(f"{MF}/encounters/{encounter['id']}/export/vtt", params={"include_notes": True})
    assert opted_in_resp.json()["combat"]["notes"] == "Secret DM plan"


def test_export_difficulty_preset_name(client: TestClient, combat_role_id: str):
    gm_profile = client.post(f"{MF}/profiles", json={"name": "Test Profile"}).json()
    presets = client.get(f"{MF}/profiles/{gm_profile['id']}/presets").json()
    preset = presets[0]
    monster = _create_monster(client, combat_role_id)
    encounter = _create_encounter(client, gm_profile_id=gm_profile["id"], preset_id=preset["id"])
    _add_entry(client, encounter["id"], monster["id"])

    body = client.get(f"{MF}/encounters/{encounter['id']}/export/vtt").json()
    assert body["combat"]["difficulty_preset_name"] == preset["name"]


def test_export_image_hash_filename_and_source_url(
    client: TestClient, combat_role_id: str, db: DBSession, monkeypatch,
):
    monster = _create_monster(client, combat_role_id)
    image_bytes = b"fake-png-bytes"
    image_url = "https://cdn.example.com/monsters/abc123.png"

    row = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster["id"]).first()
    row.image_url = image_url
    db.commit()

    monkeypatch.setattr(
        "app.monster_factory.services.planned_combat_service.fetch_image_bytes",
        lambda url: image_bytes if url == image_url else None,
    )

    encounter = _create_encounter(client)
    _add_entry(client, encounter["id"], monster["id"])

    body = client.get(f"{MF}/encounters/{encounter['id']}/export/vtt").json()
    image = body["monsters"][0]["image"]
    assert image is not None
    assert image["source_url"] == image_url
    assert image["filename"] == f"{monster['external_id']}.png"
    assert image["sha256"] == hashlib.sha256(image_bytes).hexdigest()


def test_export_zip_contains_combat_json_and_images(
    client: TestClient, combat_role_id: str, db: DBSession, monkeypatch,
):
    monster = _create_monster(client, combat_role_id)
    image_bytes = b"fake-png-bytes"
    image_url = "https://cdn.example.com/monsters/abc123.png"

    row = db.query(MonsterStatBlock).filter(MonsterStatBlock.id == monster["id"]).first()
    row.image_url = image_url
    db.commit()

    monkeypatch.setattr(
        "app.monster_factory.services.planned_combat_service.fetch_image_bytes",
        lambda url: image_bytes,
    )

    encounter = _create_encounter(client)
    _add_entry(client, encounter["id"], monster["id"])

    resp = client.get(f"{MF}/encounters/{encounter['id']}/export/vtt", params={"format": "zip"})
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"] == "application/zip"
    assert "attachment" in resp.headers["content-disposition"]

    zf = zipfile.ZipFile(io.BytesIO(resp.content))
    names = zf.namelist()
    assert "combat.json" in names
    assert f"images/{monster['external_id']}.png" in names
    assert zf.read(f"images/{monster['external_id']}.png") == image_bytes

    import json
    combat_json = json.loads(zf.read("combat.json"))
    assert combat_json["monsters"][0]["image"]["filename"] == f"{monster['external_id']}.png"


def test_export_not_found(client: TestClient):
    resp = client.get(f"{MF}/encounters/{uuid.uuid4()}/export/vtt")
    assert resp.status_code == 404
