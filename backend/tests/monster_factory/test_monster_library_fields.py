import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from app.models import CombatRoleArchetype, MonsterStatBlock
from app.utils import normalize_tag


def _make_role(db) -> CombatRoleArchetype:
    role = db.query(CombatRoleArchetype).filter(CombatRoleArchetype.name == "Test Role").first()
    if role:
        return role
    role = CombatRoleArchetype(
        id=str(uuid.uuid4()), name="Test Role", action_weight=1.0,
        hp_share_tier="medium", ac_profile="medium", damage_profile="medium",
    )
    db.add(role)
    db.commit()
    return role


def _make_monster(db, **overrides) -> MonsterStatBlock:
    role = _make_role(db)
    base = dict(
        id=str(uuid.uuid4()), name="Test Monster", combat_role_archetype_id=role.id,
        level_tier=1, hp=20, ac=14, attack_bonus=4, save_dc=12,
    )
    base.update(overrides)
    monster = MonsterStatBlock(**base)
    db.add(monster)
    db.commit()
    return monster


def test_external_id_is_auto_generated_and_unique(db):
    m1 = _make_monster(db)
    m2 = _make_monster(db)
    assert m1.external_id
    assert m2.external_id
    assert m1.external_id != m2.external_id


def test_external_id_must_be_unique(db):
    m1 = _make_monster(db)
    db.add(MonsterStatBlock(
        id=str(uuid.uuid4()), name="Dup", combat_role_archetype_id=m1.combat_role_archetype_id,
        level_tier=1, hp=10, ac=10, attack_bonus=1, save_dc=10, external_id=m1.external_id,
    ))
    with pytest.raises(IntegrityError):
        db.commit()


def test_tags_default_to_empty_list(db):
    monster = _make_monster(db)
    assert monster.tags == []


def test_tags_persist(db):
    monster = _make_monster(db, tags=["glass-cannon", "fire-immune"])
    db.refresh(monster)
    assert monster.tags == ["glass-cannon", "fire-immune"]


def test_notes_nullable(db):
    monster = _make_monster(db)
    assert monster.notes is None
    monster2 = _make_monster(db, notes="A homebrewed variant.")
    assert monster2.notes == "A homebrewed variant."


def test_origin_defaults_to_manual(db):
    monster = _make_monster(db)
    assert monster.origin == "manual"


def test_origin_check_constraint_rejects_invalid_value(db):
    db.add(MonsterStatBlock(
        id=str(uuid.uuid4()), name="Bad Origin", combat_role_archetype_id=_make_role(db).id,
        level_tier=1, hp=10, ac=10, attack_bonus=1, save_dc=10, origin="not_a_real_origin",
    ))
    with pytest.raises(IntegrityError):
        db.commit()


@pytest.mark.parametrize("origin", ["manual", "quickstart", "legacy", "fork"])
def test_origin_check_constraint_accepts_valid_values(db, origin):
    monster = _make_monster(db, origin=origin)
    assert monster.origin == origin


def test_image_url_nullable(db):
    monster = _make_monster(db)
    assert monster.image_url is None
    monster2 = _make_monster(db, image_url="https://example.com/image.png")
    assert monster2.image_url == "https://example.com/image.png"


def test_is_saved_template_means_in_library(db):
    """Quickstart monsters start combat-local (is_saved_template=False); the
    library list only shows is_saved_template=True (documented behavior, not
    enforced by a constraint)."""
    combat_local = _make_monster(db, is_saved_template=False)
    in_library = _make_monster(db, is_saved_template=True)
    assert combat_local.is_saved_template is False
    assert in_library.is_saved_template is True


# ── normalize_tag ──────────────────────────────────────────────────────────────

@pytest.mark.parametrize(
    "raw,expected",
    [
        ("Glass Cannon", "glass-cannon"),
        ("fire-immune", "fire-immune"),
        ("  Spiky Boi!! ", "spiky-boi"),
        ("Fire_Immune", "fire-immune"),
        ("ALL CAPS", "all-caps"),
        ("multiple   spaces", "multiple-spaces"),
    ],
)
def test_normalize_tag(raw, expected):
    assert normalize_tag(raw) == expected
