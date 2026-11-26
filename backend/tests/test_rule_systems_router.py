"""Router tests for the hit-chance endpoints (Combat Planner rework Task
4.7) -- thin wrappers over AbstractRuleSystem so the frontend never
duplicates the d20 math.
"""
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession

from app.models import RuleSystem


def _seed_rule_system(db: DBSession) -> int:
    rs = db.query(RuleSystem).filter(RuleSystem.slug == "dnd_5_5e").first()
    if not rs:
        rs = RuleSystem(slug="dnd_5_5e", name="D&D 5.5e", version="2024", is_default=True)
        db.add(rs)
        db.commit()
    return rs.id


def test_hit_chance_matches_rule_system_formula(client: TestClient, db: DBSession):
    rule_system_id = _seed_rule_system(db)
    resp = client.get(
        f"/api/v1/rule-systems/{rule_system_id}/hit-chance",
        params={"attack_bonus": 5, "defense": 15},
    )
    assert resp.status_code == 200, resp.text
    # (21 - (15 - 5)) / 20 = 0.55
    assert resp.json()["hit_chance"] == 0.55


def test_hit_chance_clamps_to_5_95_pct(client: TestClient, db: DBSession):
    rule_system_id = _seed_rule_system(db)
    resp = client.get(
        f"/api/v1/rule-systems/{rule_system_id}/hit-chance",
        params={"attack_bonus": 20, "defense": 5},
    )
    assert resp.json()["hit_chance"] == 0.95


def test_suggest_defense_for_hit_chance(client: TestClient, db: DBSession):
    rule_system_id = _seed_rule_system(db)
    resp = client.get(
        f"/api/v1/rule-systems/{rule_system_id}/suggest-defense",
        params={"attack_bonus": 5, "target_hit_chance": 0.55},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["defense"] == 15


def test_suggest_attack_bonus_for_hit_chance(client: TestClient, db: DBSession):
    rule_system_id = _seed_rule_system(db)
    resp = client.get(
        f"/api/v1/rule-systems/{rule_system_id}/suggest-attack-bonus",
        params={"defense": 15, "target_hit_chance": 0.55},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["attack_bonus"] == 5


def test_unknown_rule_system_is_404(client: TestClient):
    resp = client.get(
        "/api/v1/rule-systems/999999/hit-chance",
        params={"attack_bonus": 5, "defense": 15},
    )
    assert resp.status_code == 404


def test_target_hit_chance_out_of_range_is_422(client: TestClient, db: DBSession):
    rule_system_id = _seed_rule_system(db)
    resp = client.get(
        f"/api/v1/rule-systems/{rule_system_id}/suggest-defense",
        params={"attack_bonus": 5, "target_hit_chance": 1.5},
    )
    assert resp.status_code == 422
