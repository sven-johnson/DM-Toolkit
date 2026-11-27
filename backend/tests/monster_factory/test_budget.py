import json
from pathlib import Path

import pytest

from app.monster_factory.calculators.budget import (
    AllocationEntry,
    BudgetSettings,
    ModelAdjustments,
    PartySnapshot,
    compute_budget,
    compute_tally,
    distribute_remainder,
    expected_values_with_hit_chance,
    hp_each_to_share,
    rounds_to_clear,
    share_to_hp_each,
)

VECTOR_FILE = Path(__file__).parents[3] / "shared" / "test-vectors" / "combat_budget.json"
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
    fn = vector["function"]
    args = vector["args"]

    if fn == "compute_budget":
        party = PartySnapshot(**args["party"])
        settings = BudgetSettings(**args["settings"])
        adjustments = ModelAdjustments(**args["adjustments"]) if args["adjustments"] is not None else None
        result = compute_budget(party, settings, adjustments)
        return result.model_dump()

    if fn == "compute_tally":
        party = PartySnapshot(**args["party"])
        settings = BudgetSettings(**args["settings"])
        entries = [AllocationEntry(**e) for e in args["entries"]]
        adjustments = ModelAdjustments(**args["adjustments"]) if args["adjustments"] is not None else None
        result = compute_tally(party, settings, entries, adjustments)
        return result.model_dump()

    if fn == "distribute_remainder":
        entries = [AllocationEntry(**e) for e in args["entries"]]
        updated, residual = distribute_remainder(entries, args["hp_budget"], args["mode"])
        return {"entries": [e.model_dump() for e in updated], "residual": residual}

    if fn == "expected_values_with_hit_chance":
        result = expected_values_with_hit_chance(
            args["monster_damage_per_round"], args["monster_hit_chance"], args["party_total_hp"],
        )
        return result.model_dump()

    raise ValueError(f"Unknown vector function: {fn}")


@pytest.mark.parametrize("vector", VECTORS, ids=[v["name"] for v in VECTORS])
def test_shared_vector(vector):
    actual = _run_vector(vector)
    _assert_close(actual, vector["expected"])


def test_neutral_adjustments_vectors_match_each_other():
    omitted = next(v for v in VECTORS if v["name"] == "neutral_adjustments_omitted")
    explicit = next(v for v in VECTORS if v["name"] == "neutral_adjustments_explicit")
    assert omitted["expected"] == explicit["expected"]


def test_non_neutral_adjustment_leaves_raw_untouched():
    vector = next(v for v in VECTORS if v["name"] == "non_neutral_monster_damage_multiplier")
    assert vector["expected"]["raw"] != vector["expected"]["adjusted"]
    on_target_raw = next(v for v in VECTORS if v["name"] == "campaign_party_lethal_on_target")["expected"]["raw"]
    assert vector["expected"]["raw"] == on_target_raw


# ── Direct unit tests for functions not covered by shared vectors ───────────

def test_rounds_to_clear_within_nova_rounds():
    assert rounds_to_clear(hp=100, nova_rounds=2.0, party_nova=106.5, party_sustained=48) == pytest.approx(100 / 106.5)


def test_rounds_to_clear_spills_into_sustained():
    assert rounds_to_clear(hp=357, nova_rounds=2.0, party_nova=106.5, party_sustained=48) == pytest.approx(5.0)


def test_rounds_to_clear_zero_hp():
    assert rounds_to_clear(hp=0, nova_rounds=2.0, party_nova=106.5, party_sustained=48) == 0.0


def test_rounds_to_clear_none_when_undefined():
    assert rounds_to_clear(hp=357, nova_rounds=2.0, party_nova=106.5, party_sustained=0) is None


def test_share_to_hp_each():
    assert share_to_hp_each(share_pct=50, count=1, hp_budget=357) == round(0.5 * 357)


def test_hp_each_to_share():
    assert hp_each_to_share(hp_each=178, count=1, hp_budget=357) == pytest.approx(178 / 357 * 100)


def test_hp_each_to_share_zero_budget_returns_zero():
    assert hp_each_to_share(hp_each=5, count=1, hp_budget=0) == 0.0


def test_expected_values_with_hit_chance():
    result = expected_values_with_hit_chance(monster_damage_per_round=54.0, monster_hit_chance=0.65, party_total_hp=163)
    assert result.expected_damage_per_round == pytest.approx(35.1)
    assert result.expected_rounds_to_tpk == pytest.approx(163 / 35.1)


def test_expected_values_with_hit_chance_zero_damage_returns_none_clock():
    result = expected_values_with_hit_chance(monster_damage_per_round=0.0, monster_hit_chance=0.65, party_total_hp=163)
    assert result.expected_damage_per_round == 0.0
    assert result.expected_rounds_to_tpk is None
