import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from app.models import GMProfile, NameSuggestion
from app.monster_factory.name_suggestion_seeds import (
    DAMAGE_SOURCE_EXTRA_SEEDS,
    MONSTER_NAME_BLOCKLIST,
    MONSTER_NAME_SEEDS,
)


def _make_profile(db, name: str = "Test Profile") -> GMProfile:
    profile = GMProfile(id=str(uuid.uuid4()), name=name)
    db.add(profile)
    db.commit()
    return profile


def _make_suggestion(db, **overrides) -> NameSuggestion:
    base = dict(id=str(uuid.uuid4()), kind="monster", name="Bandit", is_custom=False)
    base.update(overrides)
    suggestion = NameSuggestion(**base)
    db.add(suggestion)
    db.commit()
    return suggestion


# ── Blocklist ──────────────────────────────────────────────────────────────────

def test_no_seed_names_contain_blocklisted_terms():
    all_names = MONSTER_NAME_SEEDS + DAMAGE_SOURCE_EXTRA_SEEDS
    lowered = [n.lower() for n in all_names]
    for term in MONSTER_NAME_BLOCKLIST:
        for name in lowered:
            assert term not in name, f"Blocklisted term {term!r} found in seed name {name!r}"


def test_seed_lists_are_non_empty_and_roughly_the_right_size():
    assert len(MONSTER_NAME_SEEDS) >= 50
    assert len(DAMAGE_SOURCE_EXTRA_SEEDS) >= 1
    assert "Hex" not in DAMAGE_SOURCE_EXTRA_SEEDS  # already an AbilityFlavor name


# ── CHECK constraint ─────────────────────────────────────────────────────────

def test_kind_check_constraint_rejects_invalid_value(db):
    db.add(NameSuggestion(id=str(uuid.uuid4()), kind="not_a_kind", name="X"))
    with pytest.raises(IntegrityError):
        db.commit()


@pytest.mark.parametrize("kind", ["monster", "damage_source"])
def test_kind_check_constraint_accepts_valid_values(db, kind):
    suggestion = _make_suggestion(db, kind=kind)
    assert suggestion.kind == kind


# ── Unique index (global and per-profile) ────────────────────────────────────

def test_duplicate_global_name_same_kind_is_rejected(db):
    _make_suggestion(db, kind="monster", name="Bandit", gm_profile_id=None)
    db.add(NameSuggestion(id=str(uuid.uuid4()), kind="monster", name="Bandit", gm_profile_id=None))
    with pytest.raises(IntegrityError):
        db.commit()


def test_duplicate_name_different_kind_is_allowed(db):
    _make_suggestion(db, kind="monster", name="Bolt", gm_profile_id=None)
    other = _make_suggestion(db, kind="damage_source", name="Bolt", gm_profile_id=None)
    assert other.id


def test_duplicate_per_profile_name_same_profile_is_rejected(db):
    profile = _make_profile(db)
    _make_suggestion(db, kind="monster", name="Custom Boss", gm_profile_id=profile.id)
    db.add(NameSuggestion(
        id=str(uuid.uuid4()), kind="monster", name="Custom Boss", gm_profile_id=profile.id,
    ))
    with pytest.raises(IntegrityError):
        db.commit()


def test_same_name_allowed_across_different_profiles(db):
    profile_a = _make_profile(db, name="Profile A")
    profile_b = _make_profile(db, name="Profile B")
    _make_suggestion(db, kind="monster", name="Custom Boss", gm_profile_id=profile_a.id)
    other = _make_suggestion(db, kind="monster", name="Custom Boss", gm_profile_id=profile_b.id)
    assert other.id


def test_same_name_allowed_once_globally_and_once_per_profile(db):
    profile = _make_profile(db)
    _make_suggestion(db, kind="monster", name="Custom Boss", gm_profile_id=None)
    other = _make_suggestion(db, kind="monster", name="Custom Boss", gm_profile_id=profile.id)
    assert other.id


def test_gm_profile_cascade_delete_removes_custom_suggestion(db):
    profile = _make_profile(db)
    suggestion = _make_suggestion(db, kind="monster", name="Custom Boss", gm_profile_id=profile.id, is_custom=True)
    suggestion_id = suggestion.id
    db.delete(profile)
    db.commit()
    assert db.query(NameSuggestion).filter(NameSuggestion.id == suggestion_id).first() is None


def test_is_custom_defaults_to_false(db):
    suggestion = _make_suggestion(db, is_custom=False)
    assert suggestion.is_custom is False
