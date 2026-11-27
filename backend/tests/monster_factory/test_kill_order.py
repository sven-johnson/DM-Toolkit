import json
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session as DBSession

from app.models import CombatRoleArchetype
from app.monster_factory.calculators.budget import AllocationEntry
from app.monster_factory.calculators.kill_order import simulate_kill_order

MF = "/monster-factory"

VECTOR_FILE = Path(__file__).parents[3] / "shared" / "test-vectors" / "kill_order.json"
VECTORS = json.loads(VECTOR_FILE.read_text())["vectors"]


def _assert_close(actual, expected, path=""):
    if isinstance(expected, dict):
        for key, value in expected.items():
            _assert_close(actual[key], value, f"{path}.{key}")
    elif isinstance(expected, list):
        assert len(actual) == len(expected), path
        for i, value in enumerate(expected):
            _assert_close(actual[i], value, f"{path}[{i}]")
    elif isinstance(expected, float):
        assert actual == pytest.approx(expected), path
    else:
        assert actual == expected, path


def _run_vector(vector):
    args = vector["args"]
    entries = [AllocationEntry(**e) for e in args["entries"]]
    result = simulate_kill_order(
        entries, args["party_nova"], args["party_sustained"], args["nova_rounds"], args["strategy"],
    )
    return [r.model_dump() for r in result]


@pytest.mark.parametrize("vector", VECTORS, ids=[v["name"] for v in VECTORS])
def test_shared_vector(vector):
    actual = _run_vector(vector)
    _assert_close(actual, vector["expected"])


def test_killing_the_glass_cannon_first_minimizes_cumulative_party_damage():
    """The whole point of the panel: 'kill these first' should actually
    reduce the damage the party takes, compared to the other strategies,
    for a party that can't one-round everything."""
    entries = [
        AllocationEntry(entry_id="tough", count=1, hp_each=50, damage_per_round_each=20),
        AllocationEntry(entry_id="glass_cannon", count=1, hp_each=10, damage_per_round_each=15),
        AllocationEntry(entry_id="moderate", count=1, hp_each=30, damage_per_round_each=5),
    ]
    totals = {
        strategy: simulate_kill_order(entries, 25, 15, 1, strategy)[-1].cumulative_party_damage
        for strategy in ("lowest_hp", "highest_hp", "highest_damage_per_hp")
    }
    assert totals["highest_damage_per_hp"] < totals["lowest_hp"] < totals["highest_hp"]


def test_zero_monster_count_returns_no_rounds():
    assert simulate_kill_order([], 10, 5, 1, "lowest_hp") == []


def test_zero_party_damage_stops_at_the_safety_valve_instead_of_hanging():
    entries = [AllocationEntry(entry_id="e", count=1, hp_each=10, damage_per_round_each=1)]
    result = simulate_kill_order(entries, 0, 0, 1, "lowest_hp")
    assert len(result) == 1000
    assert result[-1].monsters_remaining == 1


def test_unknown_strategy_raises():
    entries = [AllocationEntry(entry_id="e", count=1, hp_each=10, damage_per_round_each=1)]
    with pytest.raises(ValueError):
        simulate_kill_order(entries, 10, 5, 1, "nonexistent_strategy")


# ── Router endpoint ────────────────────────────────────────────────────────────

@pytest.fixture
def combat_role_id(db: DBSession) -> str:
    role = CombatRoleArchetype(
        id=str(uuid.uuid4()), name=f"Role-{uuid.uuid4()}", action_weight=1.0,
        hp_share_tier="medium", ac_profile="medium", damage_profile="medium",
    )
    db.add(role)
    db.commit()
    return role.id


def test_kill_order_endpoint_returns_all_three_strategies(client: TestClient, combat_role_id: str):
    monster = client.post(f"{MF}/monsters", json={
        "name": "Goblin", "hp": 10, "ac": 13, "attack_bonus": 4, "combat_role_archetype_id": combat_role_id,
    }).json()
    encounter = client.post(f"{MF}/encounters", json={"name": "Test Combat"}).json()
    client.put(f"{MF}/encounters/{encounter['id']}", json={
        "party_nova_damage": 30, "party_sustained_damage": 15,
    })
    client.post(f"{MF}/encounters/{encounter['id']}/entries", json={
        "monster_stat_block_id": monster["id"], "count": 2, "hp_each": 10, "damage_override": 5,
    })

    resp = client.get(f"{MF}/encounters/{encounter['id']}/kill-order")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert set(body.keys()) == {"highest_damage_per_hp", "lowest_hp", "highest_hp"}
    for strategy_rounds in body.values():
        assert len(strategy_rounds) > 0
        assert strategy_rounds[-1]["monsters_remaining"] == 0


def test_kill_order_endpoint_not_found(client: TestClient):
    resp = client.get(f"{MF}/encounters/{uuid.uuid4()}/kill-order")
    assert resp.status_code == 404
