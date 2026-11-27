"""Combat entry / scene enemy stat block and D&D Beyond export tests
(Combat Planner rework Task 5.2).

Both read from damage sources and the primary standard turn (never the
legacy actions JSON) and resolve per-combat overrides the same way the
budget tally does.
"""
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession

from app.models import CombatRoleArchetype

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


def _add_claw_and_bite(client: TestClient, monster_id: str) -> None:
    """2 Claw (1d6+2 slashing), 1 Bite (1d8+2 piercing) on the primary turn --
    the exact fixture test_detail_includes_multiattack_derived_text uses."""
    claw = client.post(f"{MF}/monsters/{monster_id}/damage-sources", json={
        "name": "Claw", "damage_dice_count": 1, "damage_die_size": 6, "flat_modifier": 2,
        "kind": "melee", "damage_type": "slashing",
    }).json()
    bite = client.post(f"{MF}/monsters/{monster_id}/damage-sources", json={
        "name": "Bite", "damage_dice_count": 1, "damage_die_size": 8, "flat_modifier": 2,
        "kind": "melee", "damage_type": "piercing",
    }).json()
    turn = client.post(f"{MF}/monsters/{monster_id}/turns", json={
        "name": "Standard", "turn_type": "standard", "is_primary": True,
    }).json()
    client.post(f"{MF}/monsters/{monster_id}/turns/{turn['id']}/items", json={
        "damage_source_id": claw["id"], "quantity": 2,
    })
    client.post(f"{MF}/monsters/{monster_id}/turns/{turn['id']}/items", json={
        "damage_source_id": bite["id"], "quantity": 1,
    })


def _create_encounter(client: TestClient, name="Test Combat") -> dict:
    resp = client.post(f"{MF}/encounters", json={"name": name})
    assert resp.status_code == 201, resp.text
    return resp.json()


def _add_entry(client: TestClient, encounter_id: str, monster_id: str, **overrides) -> dict:
    resp = client.post(f"{MF}/encounters/{encounter_id}/entries", json={
        "monster_stat_block_id": monster_id, **overrides,
    })
    assert resp.status_code == 201, resp.text
    return resp.json()["entry"]


# ── Combat entry stat block ───────────────────────────────────────────────────

def test_entry_stat_block_derived_actions_with_multiattack(client: TestClient, combat_role_id: str):
    monster = _create_monster(client, combat_role_id)
    _add_claw_and_bite(client, monster["id"])
    encounter = _create_encounter(client)
    entry = _add_entry(client, encounter["id"], monster["id"])

    resp = client.get(f"{MF}/encounters/{encounter['id']}/entries/{entry['id']}/stat-block")
    assert resp.status_code == 200, resp.text
    body = resp.json()

    lines = body["derived_actions_text"].split("\n")
    assert lines[0] == "The Bandit makes 3 attacks: 2 Claw, 1 Bite."
    assert "Claw. Melee Attack: +3 to hit, reach 5 ft.. Hit: 5.5 (1d6+2) slashing damage." in lines
    assert "Bite. Melee Attack: +3 to hit, reach 5 ft.. Hit: 6.5 (1d8+2) piercing damage." in lines
    assert len(body["damage_sources"]) == 2
    assert body["overrides_applied"] is False
    assert body["encounter_id"] == encounter["id"]
    assert body["entry_id"] == entry["id"]


def test_entry_stat_block_overrides_change_displayed_hp_ac_attack_bonus(client: TestClient, combat_role_id: str):
    monster = _create_monster(client, combat_role_id, hp=20, ac=14, attack_bonus=3)
    _add_claw_and_bite(client, monster["id"])
    encounter = _create_encounter(client)
    entry = _add_entry(
        client, encounter["id"], monster["id"],
        hp_each=40, ac_override=18, attack_bonus_override=7, name_override="Bandit Captain",
    )

    resp = client.get(f"{MF}/encounters/{encounter['id']}/entries/{entry['id']}/stat-block")
    assert resp.status_code == 200, resp.text
    body = resp.json()

    assert body["name"] == "Bandit Captain"
    assert body["hp"] == 40
    assert body["ac"] == 18
    assert body["attack_bonus"] == 7
    assert body["overrides_applied"] is True
    # Attack-bonus override is also the fallback for sources without their
    # own attack_bonus -- the Actions text must reflect the tuned value.
    assert "+7 to hit" in body["derived_actions_text"]
    assert "Bandit Captain makes" in body["derived_actions_text"]


def test_entry_stat_block_no_overrides_reports_overrides_applied_false(client: TestClient, combat_role_id: str):
    monster = _create_monster(client, combat_role_id)
    encounter = _create_encounter(client)
    entry = _add_entry(client, encounter["id"], monster["id"])

    body = client.get(f"{MF}/encounters/{encounter['id']}/entries/{entry['id']}/stat-block").json()
    assert body["overrides_applied"] is False
    assert body["name"] == "Bandit"
    assert body["hp"] == 20
    assert body["ac"] == 14
    assert body["attack_bonus"] == 3


# ── Scene enemy stat block (same resolution, reached via the scene link) ─────

def test_scene_enemy_stat_block_applies_the_same_overrides(
    client: TestClient, auth_headers: dict, scene_id: str, combat_role_id: str,
):
    monster = _create_monster(client, combat_role_id, hp=20, ac=14, attack_bonus=3)
    _add_claw_and_bite(client, monster["id"])
    encounter = _create_encounter(client)
    entry = _add_entry(client, encounter["id"], monster["id"], hp_each=50, name_override="Tuned Bandit")

    enemy = client.post(
        f"/scenes/{scene_id}/enemies",
        json={"name": "Tuned Bandit", "quantity": 1, "saved_encounter_monster_id": entry["id"]},
        headers=auth_headers,
    ).json()

    resp = client.get(f"/scenes/{scene_id}/enemies/{enemy['id']}/stat-block", headers=auth_headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["name"] == "Tuned Bandit"
    assert body["hp"] == 50
    assert body["ac"] == 14  # not overridden
    assert body["overrides_applied"] is True
    assert body["encounter_id"] == encounter["id"]
    assert body["entry_id"] == entry["id"]


# ── D&D Beyond export ──────────────────────────────────────────────────────────

def test_export_uses_effective_values_and_rollable_tags(client: TestClient, combat_role_id: str):
    monster = _create_monster(client, combat_role_id, hp=20, ac=14, attack_bonus=3)
    _add_claw_and_bite(client, monster["id"])
    encounter = _create_encounter(client)
    entry = _add_entry(
        client, encounter["id"], monster["id"],
        hp_each=40, ac_override=18, attack_bonus_override=7,
    )

    resp = client.post(f"{MF}/encounters/{encounter['id']}/entries/{entry['id']}/export/dndbeyond")
    assert resp.status_code == 200, resp.text
    body = resp.json()

    assert body["hp"] == 40
    assert body["ac"] == 18
    assert "[[/r 1d6+2]]" in body["actions_text"]
    assert "[[/r 1d8+2]]" in body["actions_text"]
    assert "+7 to hit" in body["actions_text"]
    assert "Multiattack" in body["actions_text"]
    assert "makes 3 attacks: 2 Claw, 1 Bite" in body["actions_text"]


def test_export_save_based_source_uses_save_tag_with_ability_abbreviation(client: TestClient, combat_role_id: str):
    monster = _create_monster(client, combat_role_id)
    client.post(f"{MF}/monsters/{monster['id']}/damage-sources", json={
        "name": "Breath", "damage_dice_count": 4, "damage_die_size": 6, "flat_modifier": 0,
        "kind": "save", "damage_type": "fire", "save_dc": 15, "save_ability": "Dexterity",
    })
    encounter = _create_encounter(client)
    entry = _add_entry(client, encounter["id"], monster["id"])

    resp = client.post(f"{MF}/encounters/{encounter['id']}/entries/{entry['id']}/export/dndbeyond")
    assert resp.status_code == 200, resp.text
    actions_text = resp.json()["actions_text"]
    assert "[[/save 15 dex]]" in actions_text
    assert "[[/r 4d6]]" in actions_text
