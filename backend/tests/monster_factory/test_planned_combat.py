"""Router tests for planned combats, presets, quickstart, and name
suggestions (Combat Planner rework Task 3.3).
"""
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession

from app.models import (
    Campaign,
    Character,
    CombatRoleArchetype,
    EncounterTemplate,
    EncounterTemplateSlot,
    RuleSystem,
    SavedEncounter,
    SavedEncounterMonster,
)

MF = "/monster-factory"


# ── Shared fixtures ────────────────────────────────────────────────────────────

@pytest.fixture
def combat_role_id(db: DBSession) -> str:
    role = CombatRoleArchetype(
        id=str(uuid.uuid4()), name=f"Role-{uuid.uuid4()}", action_weight=1.0,
        hp_share_tier="medium", ac_profile="medium", damage_profile="medium",
    )
    db.add(role)
    db.commit()
    return role.id


@pytest.fixture
def gm_profile_id(client: TestClient) -> str:
    resp = client.post(f"{MF}/profiles", json={"name": "Test Profile"})
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


@pytest.fixture
def preset_id(client: TestClient, gm_profile_id: str) -> str:
    resp = client.get(f"{MF}/profiles/{gm_profile_id}/presets")
    presets = resp.json()
    assert presets, "a new GM profile should come with default difficulty presets"
    return presets[0]["id"]


def _create_monster(client: TestClient, combat_role_id: str, name="Goblin", hp=10, ac=13, attack_bonus=4):
    resp = client.post(f"{MF}/monsters", json={
        "name": name, "hp": hp, "ac": ac, "attack_bonus": attack_bonus,
        "combat_role_archetype_id": combat_role_id,
    })
    assert resp.status_code == 201, resp.text
    return resp.json()


def _create_blank_encounter(client: TestClient, name="Test Combat", **extra) -> dict:
    body = {"name": name, **extra}
    resp = client.post(f"{MF}/encounters", json=body)
    assert resp.status_code == 201, resp.text
    return resp.json()


def _add_entry(client: TestClient, encounter_id: str, monster_id: str, **overrides) -> dict:
    resp = client.post(f"{MF}/encounters/{encounter_id}/entries", json={
        "monster_stat_block_id": monster_id, **overrides,
    })
    assert resp.status_code == 201, resp.text
    return resp.json()


# ── Presets CRUD ───────────────────────────────────────────────────────────────

def test_create_list_update_delete_preset(client: TestClient, gm_profile_id: str):
    resp = client.post(f"{MF}/profiles/{gm_profile_id}/presets", json={
        "name": "Custom", "nova_rounds": 1.5, "sustained_rounds": 3.0, "tpk_rounds": 6.0,
        "target_player_hit_pct": 55, "target_monster_hit_pct": 60,
    })
    assert resp.status_code == 201, resp.text
    preset = resp.json()

    resp = client.get(f"{MF}/profiles/{gm_profile_id}/presets")
    assert any(p["id"] == preset["id"] for p in resp.json())

    resp = client.put(f"{MF}/profiles/{gm_profile_id}/presets/{preset['id']}", json={
        "name": "Custom Updated", "nova_rounds": 2.0, "sustained_rounds": 3.0, "tpk_rounds": 6.0,
        "target_player_hit_pct": 55, "target_monster_hit_pct": 60,
    })
    assert resp.status_code == 200
    assert resp.json()["name"] == "Custom Updated"

    resp = client.delete(f"{MF}/profiles/{gm_profile_id}/presets/{preset['id']}")
    assert resp.status_code == 204
    resp = client.get(f"{MF}/profiles/{gm_profile_id}/presets")
    assert all(p["id"] != preset["id"] for p in resp.json())


@pytest.mark.parametrize("field,value", [
    ("nova_rounds", 0), ("sustained_rounds", -1), ("tpk_rounds", 0),
    ("target_player_hit_pct", 4), ("target_monster_hit_pct", 96),
])
def test_preset_range_validation(client: TestClient, gm_profile_id: str, field, value):
    body = {
        "name": "Bad", "nova_rounds": 1.5, "sustained_rounds": 3.0, "tpk_rounds": 6.0,
        "target_player_hit_pct": 55, "target_monster_hit_pct": 60,
    }
    body[field] = value
    resp = client.post(f"{MF}/profiles/{gm_profile_id}/presets", json=body)
    assert resp.status_code == 422


# ── Blank / entries CRUD / tally ────────────────────────────────────────────────

def test_create_blank_encounter_has_no_entries(client: TestClient):
    encounter = _create_blank_encounter(client)
    assert encounter["encounter_monsters"] == []
    assert encounter["resolved_entries"] == {}


def test_entry_mutations_bump_encounter_updated_at(client: TestClient, combat_role_id: str):
    """SQLAlchemy's onupdate only fires on a direct column change, never on a
    child row changing -- scene attachment's "changed since attached" check
    (Task 5.1) depends on updated_at actually moving when entries do."""
    monster = _create_monster(client, combat_role_id)
    encounter = _create_blank_encounter(client)
    before = encounter["updated_at"]

    added = _add_entry(client, encounter["id"], monster["id"])
    after_create = client.get(f"{MF}/encounters/{encounter['id']}").json()["updated_at"]
    assert after_create > before

    entry_id = added["entry"]["id"]
    client.put(f"{MF}/encounters/{encounter['id']}/entries/{entry_id}", json={"hp_each": 20})
    after_update = client.get(f"{MF}/encounters/{encounter['id']}").json()["updated_at"]
    assert after_update >= after_create

    client.put(f"{MF}/encounters/{encounter['id']}/entries/reorder", json=[
        {"id": entry_id, "sort_order": 0},
    ])
    after_reorder = client.get(f"{MF}/encounters/{encounter['id']}").json()["updated_at"]
    assert after_reorder >= after_update

    client.delete(f"{MF}/encounters/{encounter['id']}/entries/{entry_id}")
    after_delete = client.get(f"{MF}/encounters/{encounter['id']}").json()["updated_at"]
    assert after_delete >= after_reorder


def test_entry_create_update_delete_returns_tally(client: TestClient, combat_role_id: str):
    monster = _create_monster(client, combat_role_id)
    encounter = _create_blank_encounter(client)

    resp = client.post(f"{MF}/encounters/{encounter['id']}/entries", json={
        "monster_stat_block_id": monster["id"], "count": 2, "hp_each": 15,
    })
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["entry"]["count"] == 2
    assert "tally" in body and body["tally"] is not None
    entry_id = body["entry"]["id"]

    resp = client.put(f"{MF}/encounters/{encounter['id']}/entries/{entry_id}", json={"hp_each": 20})
    assert resp.status_code == 200
    assert resp.json()["entry"]["hp_each"] == 20
    assert resp.json()["tally"] is not None

    resp = client.delete(f"{MF}/encounters/{encounter['id']}/entries/{entry_id}")
    assert resp.status_code == 200
    assert resp.json()["entry"] is None
    assert resp.json()["tally"] is not None

    detail = client.get(f"{MF}/encounters/{encounter['id']}").json()
    assert detail["encounter_monsters"] == []


def test_entry_inline_monster_creates_combat_local_stat_block(client: TestClient, combat_role_id: str):
    encounter = _create_blank_encounter(client)
    resp = client.post(f"{MF}/encounters/{encounter['id']}/entries", json={
        "inline_monster": {
            "name": "Ad-hoc Thug", "hp": 12, "ac": 12, "attack_bonus": 3,
            "combat_role_archetype_id": combat_role_id,
        },
        "count": 1,
    })
    assert resp.status_code == 201, resp.text
    detail = client.get(f"{MF}/encounters/{encounter['id']}").json()
    assert len(detail["encounter_monsters"]) == 1
    assert detail["encounter_monsters"][0]["monster_stat_block"]["name"] == "Ad-hoc Thug"
    assert detail["encounter_monsters"][0]["monster_stat_block"]["is_saved_template"] is False


def test_entry_reorder(client: TestClient, combat_role_id: str):
    monster = _create_monster(client, combat_role_id)
    encounter = _create_blank_encounter(client)
    e1 = _add_entry(client, encounter["id"], monster["id"])
    e2 = _add_entry(client, encounter["id"], monster["id"])

    resp = client.put(f"{MF}/encounters/{encounter['id']}/entries/reorder", json=[
        {"id": e1["entry"]["id"], "sort_order": 1},
        {"id": e2["entry"]["id"], "sort_order": 0},
    ])
    assert resp.status_code == 200, resp.text

    detail = client.get(f"{MF}/encounters/{encounter['id']}").json()
    ordered_ids = [m["id"] for m in detail["encounter_monsters"]]
    assert ordered_ids == [e2["entry"]["id"], e1["entry"]["id"]]


def test_cross_encounter_entry_rejected(client: TestClient, combat_role_id: str):
    monster = _create_monster(client, combat_role_id)
    e1 = _create_blank_encounter(client, name="A")
    e2 = _create_blank_encounter(client, name="B")
    entry = _add_entry(client, e1["id"], monster["id"])

    resp = client.put(f"{MF}/encounters/{e2['id']}/entries/{entry['entry']['id']}", json={"hp_each": 5})
    assert resp.status_code == 404


# ── Fork entry monster ("Duplicate as new monster") ────────────────────────────

def test_fork_entry_monster_leaves_library_monster_untouched(client: TestClient, combat_role_id: str):
    monster = _create_monster(client, combat_role_id)
    encounter = _create_blank_encounter(client)
    added = _add_entry(client, encounter["id"], monster["id"], hp_each=12)
    entry_id = added["entry"]["id"]

    resp = client.post(f"{MF}/encounters/{encounter['id']}/entries/{entry_id}/fork")
    assert resp.status_code == 201, resp.text
    body = resp.json()
    forked_monster_id = body["entry"]["monster_stat_block"]["id"]
    assert forked_monster_id != monster["id"]
    assert body["entry"]["monster_stat_block"]["name"] == f"{monster['name']} (combat copy)"
    assert body["entry"]["monster_stat_block"]["is_saved_template"] is False
    assert body["entry"]["hp_each"] == 12

    original = client.get(f"{MF}/monsters/{monster['id']}").json()
    assert original["name"] == monster["name"]


def test_fork_entry_monster_removes_previous_combat_local_copy(client: TestClient, combat_role_id: str):
    encounter = _create_blank_encounter(client)
    resp = client.post(f"{MF}/encounters/{encounter['id']}/entries", json={
        "inline_monster": {
            "name": "Throwaway", "hp": 5, "ac": 10, "attack_bonus": 1,
            "combat_role_archetype_id": combat_role_id,
        },
        "count": 1,
    })
    entry_id = resp.json()["entry"]["id"]
    first_monster_id = resp.json()["entry"]["monster_stat_block"]["id"]

    resp = client.post(f"{MF}/encounters/{encounter['id']}/entries/{entry_id}/fork")
    assert resp.status_code == 201, resp.text

    resp = client.get(f"{MF}/monsters", params={"q": "Throwaway", "include_local": True})
    ids = [m["id"] for m in resp.json()["items"]]
    assert first_monster_id not in ids


# ── Update / delete / list filters ─────────────────────────────────────────────

def test_update_encounter_budget_fields_leaves_party_untouched(client: TestClient):
    encounter = _create_blank_encounter(client)
    resp = client.put(f"{MF}/encounters/{encounter['id']}", json={
        "name": "Renamed", "status": "ready", "nova_rounds": 2.0, "target_player_hit_pct": 50,
    })
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["name"] == "Renamed"
    assert body["status"] == "ready"
    assert float(body["nova_rounds"]) == 2.0
    assert body["target_player_hit_pct"] == 50
    assert body["party_size"] == encounter["party_size"]
    assert body["party_total_hp"] == encounter["party_total_hp"]


def test_encounter_out_includes_gm_profile_and_party_fields(client: TestClient, gm_profile_id: str):
    encounter = _create_blank_encounter(client, gm_profile_id=gm_profile_id)
    assert encounter["gm_profile_id"] == gm_profile_id
    assert encounter["party_lowest_hp"] == 0
    assert encounter["party_avg_ac"] == 0.0


def test_manual_party_override_without_campaign(client: TestClient):
    encounter = _create_blank_encounter(client)
    assert encounter["campaign_id"] is None

    resp = client.put(f"{MF}/encounters/{encounter['id']}", json={
        "party_size": 4, "party_avg_level": 5, "party_total_hp": 160,
        "party_lowest_hp": 30, "party_avg_ac": 15.5, "party_nova_damage": 48.0,
        "party_sustained_damage": 20.0,
    })
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["party_size"] == 4
    assert body["party_avg_level"] == 5
    assert body["party_total_hp"] == 160
    assert body["party_lowest_hp"] == 30
    assert body["party_avg_ac"] == 15.5
    assert body["party_nova_damage"] == 48.0
    assert body["party_sustained_damage"] == 20.0


def test_list_filters(client: TestClient):
    _create_blank_encounter(client, name="Goblin Ambush")
    e2 = _create_blank_encounter(client, name="Dragon Lair")
    client.put(f"{MF}/encounters/{e2['id']}", json={"status": "ready"})

    resp = client.get(f"{MF}/encounters", params={"name": "goblin"})
    names = [r["name"] for r in resp.json()["items"]]
    assert names == ["Goblin Ambush"]

    resp = client.get(f"{MF}/encounters", params={"status": "ready"})
    names = [r["name"] for r in resp.json()["items"]]
    assert names == ["Dragon Lair"]


def test_delete_encounter_removes_combat_local_monsters(client: TestClient, combat_role_id: str):
    encounter = _create_blank_encounter(client)
    client.post(f"{MF}/encounters/{encounter['id']}/entries", json={
        "inline_monster": {
            "name": "Throwaway", "hp": 5, "ac": 10, "attack_bonus": 1,
            "combat_role_archetype_id": combat_role_id,
        },
        "count": 1,
    })
    resp = client.delete(f"{MF}/encounters/{encounter['id']}")
    assert resp.status_code == 204
    resp = client.get(f"{MF}/monsters", params={"q": "Throwaway", "include_local": True})
    assert resp.json()["items"] == []


# ── Duplicate ───────────────────────────────────────────────────────────────────

def test_duplicate_deep_copies_combat_local_monster(client: TestClient, combat_role_id: str):
    encounter = _create_blank_encounter(client, name="Original")
    client.post(f"{MF}/encounters/{encounter['id']}/entries", json={
        "inline_monster": {
            "name": "Local Thug", "hp": 8, "ac": 11, "attack_bonus": 2,
            "combat_role_archetype_id": combat_role_id,
        },
        "count": 1,
    })
    original_detail = client.get(f"{MF}/encounters/{encounter['id']}").json()
    original_monster_id = original_detail["encounter_monsters"][0]["monster_stat_block"]["id"]

    resp = client.post(f"{MF}/encounters/{encounter['id']}/duplicate")
    assert resp.status_code == 201, resp.text
    copy = resp.json()
    assert copy["name"] == "Original (copy)"
    assert copy["status"] == "draft"
    copy_monster_id = copy["encounter_monsters"][0]["monster_stat_block"]["id"]
    assert copy_monster_id != original_monster_id

    # Deleting the original must not fail or touch the copy's own monster row.
    resp = client.delete(f"{MF}/encounters/{encounter['id']}")
    assert resp.status_code == 204
    still_there = client.get(f"{MF}/encounters/{copy['id']}")
    assert still_there.status_code == 200
    assert still_there.json()["encounter_monsters"][0]["monster_stat_block"]["id"] == copy_monster_id


# ── Refresh party / apply preset / distribute remainder ────────────────────────

def _seed_rule_system(db: DBSession) -> None:
    if not db.query(RuleSystem).filter(RuleSystem.slug == "dnd_5_5e").first():
        db.add(RuleSystem(slug="dnd_5_5e", name="D&D 5.5e", version="2024", is_default=True))
        db.commit()


def test_refresh_party_changes_only_snapshot(client: TestClient, db: DBSession, campaign_id: str):
    _seed_rule_system(db)
    db.add(Character(id=str(uuid.uuid4()), campaign_id=campaign_id, name="Tom", level=5, max_hp=40, ac=16))
    db.commit()

    encounter = _create_blank_encounter(client, name="Needs Party", campaign_id=campaign_id)
    assert encounter["party_size"] == 1  # placeholder until refresh-party is called

    resp = client.put(f"{MF}/encounters/{encounter['id']}", json={"name": "Renamed First"})
    assert resp.status_code == 200

    resp = client.post(f"{MF}/encounters/{encounter['id']}/refresh-party")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["party_size"] == 1
    assert body["party_total_hp"] == 40
    assert body["name"] == "Renamed First"  # untouched by refresh


def test_create_blank_encounter_with_empty_campaign_still_succeeds(client: TestClient, campaign_id: str):
    """A brand-new campaign has no characters yet -- that must not block
    creating the builder page's starting combat (Task 4.5)."""
    encounter = _create_blank_encounter(client, campaign_id=campaign_id)
    assert encounter["campaign_id"] == campaign_id
    assert encounter["party_size"] == 1
    assert encounter["party_total_hp"] == 0.0


def test_refresh_party_without_campaign_is_400(client: TestClient):
    encounter = _create_blank_encounter(client)
    resp = client.post(f"{MF}/encounters/{encounter['id']}/refresh-party")
    assert resp.status_code == 400


def test_apply_preset_copies_budget_values(client: TestClient, gm_profile_id: str, preset_id: str):
    encounter = _create_blank_encounter(client)
    resp = client.get(f"{MF}/profiles/{gm_profile_id}/presets/")
    resp = client.post(f"{MF}/encounters/{encounter['id']}/apply-preset", json={"preset_id": preset_id})
    assert resp.status_code == 200, resp.text
    preset = client.get(f"{MF}/profiles/{gm_profile_id}/presets").json()[0]
    body = resp.json()
    assert float(body["nova_rounds"]) == pytest.approx(float(preset["nova_rounds"]))
    assert body["target_player_hit_pct"] == preset["target_player_hit_pct"]


def test_distribute_remainder_honors_locks(client: TestClient, db: DBSession, combat_role_id: str):
    monster = _create_monster(client, combat_role_id)
    encounter = _create_blank_encounter(client)

    locked = _add_entry(client, encounter["id"], monster["id"], count=1, hp_each=50, hp_locked=True)
    unlocked_a = _add_entry(client, encounter["id"], monster["id"], count=1, hp_each=10)
    unlocked_b = _add_entry(client, encounter["id"], monster["id"], count=1, hp_each=30)

    enc_row = db.query(SavedEncounter).filter(SavedEncounter.id == encounter["id"]).first()
    enc_row.party_nova_damage = 100.0
    enc_row.party_sustained_damage = 20.0
    db.commit()
    # hp_budget = nova_rounds(1.0) * 100 + sustained_rounds(2.0) * 20 = 140.
    # The Task 2.2 calculator's remainder is against ALL entries' current
    # hp_each (including locked): 140 - (50+10+30) = 50, split equally and
    # added as a delta on top of each unlocked entry's current value ->
    # 10 + 25 = 35, 30 + 25 = 55.

    resp = client.post(f"{MF}/encounters/{encounter['id']}/distribute-remainder", json={"mode": "equal"})
    assert resp.status_code == 200, resp.text
    by_id = {m["id"]: m for m in resp.json()["encounter_monsters"]}
    assert by_id[locked["entry"]["id"]]["hp_each"] == 50
    assert by_id[unlocked_a["entry"]["id"]]["hp_each"] == 35
    assert by_id[unlocked_b["entry"]["id"]]["hp_each"] == 55


def test_distribute_remainder_proportional_mode(client: TestClient, db: DBSession, combat_role_id: str):
    monster = _create_monster(client, combat_role_id)
    encounter = _create_blank_encounter(client)

    locked = _add_entry(client, encounter["id"], monster["id"], count=1, hp_each=50, hp_locked=True)
    # Unlocked entries start at a 1:3 ratio (10 vs 30) -- proportional mode
    # must preserve that ratio across the new remainder, not split it evenly.
    unlocked_a = _add_entry(client, encounter["id"], monster["id"], count=1, hp_each=10)
    unlocked_b = _add_entry(client, encounter["id"], monster["id"], count=1, hp_each=30)

    enc_row = db.query(SavedEncounter).filter(SavedEncounter.id == encounter["id"]).first()
    enc_row.party_nova_damage = 100.0
    enc_row.party_sustained_damage = 20.0
    db.commit()
    # hp_budget = 140, remainder against all entries' current hp_each
    # (140 - (50+10+30)) = 50, weighted 10:30 among the unlocked entries and
    # added as a delta: 10 + round(50*10/40) = 10 + 12 = 22;
    # 30 + round(50*30/40) = 30 + 38 = 68 (round-half-to-even).

    resp = client.post(
        f"{MF}/encounters/{encounter['id']}/distribute-remainder", json={"mode": "proportional"}
    )
    assert resp.status_code == 200, resp.text
    by_id = {m["id"]: m for m in resp.json()["encounter_monsters"]}
    assert by_id[locked["entry"]["id"]]["hp_each"] == 50
    assert by_id[unlocked_a["entry"]["id"]]["hp_each"] == 22
    assert by_id[unlocked_b["entry"]["id"]]["hp_each"] == 68


# ── Save-as-template / quickstart round trip ───────────────────────────────────

def test_quickstart_is_not_persisted(client: TestClient, db: DBSession, campaign_id: str, combat_role_id: str):
    _seed_rule_system(db)
    db.add(Character(id=str(uuid.uuid4()), campaign_id=campaign_id, name="Tom", level=5, max_hp=40, ac=16))
    db.commit()

    template = EncounterTemplate(id=str(uuid.uuid4()), name="Basic Skirmish", is_custom=True)
    db.add(template)
    db.flush()
    db.add(EncounterTemplateSlot(
        id=str(uuid.uuid4()), encounter_template_id=template.id,
        combat_role_archetype_id=combat_role_id, default_count=2, sort_order=0,
    ))
    db.commit()

    before = db.query(SavedEncounter).count()
    resp = client.post(f"{MF}/quickstart", json={
        "template_id": template.id, "campaign_id": campaign_id, "gm_profile_id": str(uuid.uuid4()),
        "preset": {
            "nova_rounds": 1.0, "sustained_rounds": 2.0, "tpk_rounds": 6.0,
            "target_player_hit_pct": 55, "target_monster_hit_pct": 60,
        },
    })
    # gm_profile_id doesn't exist -> this specific call fails validation,
    # proving no persistence happens even on a request this far along.
    assert resp.status_code == 400
    after = db.query(SavedEncounter).count()
    assert after == before


def test_quickstart_with_real_profile_returns_draft(
    client: TestClient, db: DBSession, campaign_id: str, combat_role_id: str, gm_profile_id: str
):
    _seed_rule_system(db)
    db.add(Character(id=str(uuid.uuid4()), campaign_id=campaign_id, name="Tom", level=5, max_hp=40, ac=16))
    db.commit()

    template = EncounterTemplate(id=str(uuid.uuid4()), name="Basic Skirmish 2", is_custom=True)
    db.add(template)
    db.flush()
    db.add(EncounterTemplateSlot(
        id=str(uuid.uuid4()), encounter_template_id=template.id,
        combat_role_archetype_id=combat_role_id, default_count=1, sort_order=0,
    ))
    db.commit()

    before = db.query(SavedEncounter).count()
    resp = client.post(f"{MF}/quickstart", json={
        "template_id": template.id, "campaign_id": campaign_id, "gm_profile_id": gm_profile_id,
        "preset": {
            "nova_rounds": 1.0, "sustained_rounds": 2.0, "tpk_rounds": 6.0,
            "target_player_hit_pct": 55, "target_monster_hit_pct": 60,
        },
    })
    assert resp.status_code == 200, resp.text
    draft = resp.json()
    assert draft["template_name"] == "Basic Skirmish 2"
    assert len(draft["slots"]) == 1
    assert db.query(SavedEncounter).count() == before


def test_quickstart_party_override_bypasses_the_campaign_party(
    client: TestClient, db: DBSession, campaign_id: str, combat_role_id: str, gm_profile_id: str
):
    """The campaign has zero characters -- party_snapshot_from_campaign would
    raise -- but an explicit party_override lets the wizard's Party step
    (Task 4.8) size the draft anyway."""
    _seed_rule_system(db)

    template = EncounterTemplate(id=str(uuid.uuid4()), name="Override Test", is_custom=True)
    db.add(template)
    db.flush()
    db.add(EncounterTemplateSlot(
        id=str(uuid.uuid4()), encounter_template_id=template.id,
        combat_role_archetype_id=combat_role_id, default_count=1, sort_order=0,
        hp_share_pct=100, damage_share_pct=100,
    ))
    db.commit()

    resp = client.post(f"{MF}/quickstart", json={
        "template_id": template.id, "campaign_id": campaign_id, "gm_profile_id": gm_profile_id,
        "preset": {
            "nova_rounds": 1.0, "sustained_rounds": 2.0, "tpk_rounds": 6.0,
            "target_player_hit_pct": 55, "target_monster_hit_pct": 60,
        },
        "party_override": {
            "party_size": 4, "total_hp": 160.0, "lowest_hp": 30.0, "avg_ac": 15.0,
            "avg_attack_bonus": 6.0, "party_nova": 80.0, "party_sustained": 30.0,
        },
    })
    assert resp.status_code == 200, resp.text
    draft = resp.json()
    # hp_budget = 1*80 + 2*30 = 140; single 100%-share slot gets it all.
    assert draft["hp_budget"] == pytest.approx(140.0)


def test_create_from_draft_with_empty_campaign_still_succeeds(
    client: TestClient, db: DBSession, campaign_id: str, combat_role_id: str, gm_profile_id: str
):
    """Same empty-campaign tolerance as the blank-combat create path, but for
    the draft-from-quickstart path (Task 4.8) -- the wizard's own
    party_override is how the DM supplies party data in this case, applied
    as a follow-up update after create, so this path must not reject the
    create outright."""
    _seed_rule_system(db)

    template = EncounterTemplate(id=str(uuid.uuid4()), name="Draft Create Test", is_custom=True)
    db.add(template)
    db.flush()
    db.add(EncounterTemplateSlot(
        id=str(uuid.uuid4()), encounter_template_id=template.id,
        combat_role_archetype_id=combat_role_id, default_count=1, sort_order=0,
        hp_share_pct=100, damage_share_pct=100,
    ))
    db.commit()

    resp = client.get(f"{MF}/profiles/{gm_profile_id}/presets")
    preset_id = resp.json()[0]["id"]

    resp = client.post(f"{MF}/quickstart", json={
        "template_id": template.id, "campaign_id": campaign_id, "gm_profile_id": gm_profile_id,
        "preset_id": preset_id,
        "party_override": {
            "party_size": 4, "total_hp": 160.0, "lowest_hp": 30.0, "avg_ac": 15.0,
            "avg_attack_bonus": 6.0, "party_nova": 80.0, "party_sustained": 30.0,
        },
    })
    assert resp.status_code == 200, resp.text
    draft = resp.json()

    resp = client.post(f"{MF}/encounters", json={
        "draft": draft, "name": draft["template_name"], "gm_profile_id": gm_profile_id,
        "campaign_id": campaign_id, "preset_id": preset_id,
    })
    assert resp.status_code == 201, resp.text
    encounter = resp.json()
    assert len(encounter["encounter_monsters"]) == 1
    # No characters in this campaign, so the create-time refresh leaves the
    # zero-default snapshot -- the caller (the wizard) reapplies party_override.
    assert encounter["party_total_hp"] == 0.0


def test_save_as_template_round_trips_shares_into_quickstart(
    client: TestClient, db: DBSession, campaign_id: str, combat_role_id: str, gm_profile_id: str
):
    _seed_rule_system(db)
    db.add(Character(id=str(uuid.uuid4()), campaign_id=campaign_id, name="Tom", level=5, max_hp=40, ac=16))
    db.commit()

    monster_a = _create_monster(client, combat_role_id, name="Brute", hp=30, attack_bonus=5)
    monster_b = _create_monster(client, combat_role_id, name="Skirmisher", hp=10, attack_bonus=5)

    encounter_id = str(uuid.uuid4())
    db.add(SavedEncounter(
        id=encounter_id, name="Share Source", difficulty="medium",
        party_size=4, party_avg_level=5, party_avg_hp=40.0, party_total_hp=160.0,
        party_lowest_hp=30, party_avg_ac=15.0, party_nova_damage=80.0, party_sustained_damage=30.0,
        expected_rounds=3.0, expected_rounds_min=2.0, expected_rounds_max=4.0,
    ))
    db.add(SavedEncounterMonster(
        id=str(uuid.uuid4()), saved_encounter_id=encounter_id,
        monster_stat_block_id=monster_a["id"], count=1, sort_order=0, hp_each=90,
    ))
    db.add(SavedEncounterMonster(
        id=str(uuid.uuid4()), saved_encounter_id=encounter_id,
        monster_stat_block_id=monster_b["id"], count=1, sort_order=1, hp_each=30,
    ))
    db.commit()

    resp = client.post(f"{MF}/encounters/{encounter_id}/save-as-template", json={"name": "RT Template"})
    assert resp.status_code == 201, resp.text
    template = resp.json()
    slots = sorted(template["slots"], key=lambda s: s["sort_order"])
    assert [s["hp_share_pct"] for s in slots] == [75, 25]  # 90/(90+30), 30/(90+30)

    resp = client.post(f"{MF}/quickstart", json={
        "template_id": template["id"], "campaign_id": campaign_id, "gm_profile_id": gm_profile_id,
        "preset": {
            "nova_rounds": 1.0, "sustained_rounds": 2.0, "tpk_rounds": 6.0,
            "target_player_hit_pct": 55, "target_monster_hit_pct": 60,
        },
    })
    assert resp.status_code == 200, resp.text
    draft = resp.json()
    draft_shares = sorted((s["hp_share_pct"] for s in draft["slots"]), reverse=True)
    assert draft_shares == [pytest.approx(75.0, abs=0.5), pytest.approx(25.0, abs=0.5)]


def test_edit_and_delete_custom_template(client: TestClient, db: DBSession, combat_role_id: str):
    monster = _create_monster(client, combat_role_id)
    encounter_id = str(uuid.uuid4())
    db.add(SavedEncounter(
        id=encounter_id, name="Share Source", difficulty="medium",
        party_size=1, party_avg_level=1, party_avg_hp=10.0, party_total_hp=10.0,
        party_lowest_hp=10, party_avg_ac=10.0, party_nova_damage=10.0, party_sustained_damage=5.0,
        expected_rounds=3.0, expected_rounds_min=2.0, expected_rounds_max=4.0,
    ))
    db.add(SavedEncounterMonster(
        id=str(uuid.uuid4()), saved_encounter_id=encounter_id,
        monster_stat_block_id=monster["id"], count=1, sort_order=0, hp_each=10,
    ))
    db.commit()

    resp = client.post(f"{MF}/encounters/{encounter_id}/save-as-template", json={"name": "Editable"})
    assert resp.status_code == 201, resp.text
    template = resp.json()
    slot_id = template["slots"][0]["id"]

    resp = client.put(f"{MF}/encounter-templates/{template['id']}", json={"name": "Renamed"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["name"] == "Renamed"

    resp = client.put(
        f"{MF}/encounter-templates/{template['id']}/slots/{slot_id}",
        json={"label": "Brute Squad", "default_count": 3, "hp_share_pct": 80},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["label"] == "Brute Squad"
    assert body["default_count"] == 3
    assert body["hp_share_pct"] == 80

    resp = client.delete(f"{MF}/encounter-templates/{template['id']}")
    assert resp.status_code == 204
    assert client.get(f"{MF}/encounter-templates/{template['id']}").status_code == 404


def test_seeded_template_cannot_be_edited_or_deleted(client: TestClient, db: DBSession, combat_role_id: str):
    template = EncounterTemplate(id=str(uuid.uuid4()), name="Seeded", is_custom=False)
    db.add(template)
    db.flush()
    slot = EncounterTemplateSlot(
        id=str(uuid.uuid4()), encounter_template_id=template.id,
        combat_role_archetype_id=combat_role_id, default_count=1, sort_order=0,
    )
    db.add(slot)
    db.commit()

    assert client.put(f"{MF}/encounter-templates/{template.id}", json={"name": "Hacked"}).status_code == 403
    assert client.put(
        f"{MF}/encounter-templates/{template.id}/slots/{slot.id}", json={"default_count": 9},
    ).status_code == 403
    assert client.delete(f"{MF}/encounter-templates/{template.id}").status_code == 403


# ── Name suggestions ─────────────────────────────────────────────────────────

def test_name_suggestion_create_search_delete(client: TestClient, gm_profile_id: str):
    resp = client.post(f"{MF}/name-suggestions", json={
        "kind": "monster", "name": "Zarbok the Unspeakable", "gm_profile_id": gm_profile_id,
    })
    assert resp.status_code == 201, resp.text
    suggestion = resp.json()
    assert suggestion["is_custom"] is True

    resp = client.get(
        f"{MF}/name-suggestions", params={"kind": "monster", "q": "zarbok", "gm_profile_id": gm_profile_id}
    )
    assert any(s["id"] == suggestion["id"] for s in resp.json())

    resp = client.get(f"{MF}/name-suggestions", params={"kind": "monster"})
    assert all(s["id"] != suggestion["id"] for s in resp.json()), (
        "without gm_profile_id, only global suggestions should be returned"
    )

    resp = client.delete(f"{MF}/name-suggestions/{suggestion['id']}")
    assert resp.status_code == 204


def test_name_suggestion_delete_rejects_non_custom(client: TestClient, db: DBSession):
    from app.models import NameSuggestion
    seeded = NameSuggestion(id=str(uuid.uuid4()), kind="monster", name="Goblin Seed", is_custom=False)
    db.add(seeded)
    db.commit()

    resp = client.delete(f"{MF}/name-suggestions/{seeded.id}")
    assert resp.status_code == 400
