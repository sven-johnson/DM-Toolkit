from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session as DBSession

from ..database import get_db
from ..models import RuleSystem, SkillDefinition, StatDefinition
from ..rule_systems.loader import get_rule_system
from ..schemas import RuleSystemOut

router = APIRouter()


def _get_rule_system_impl(rule_system_id: int, db: DBSession):
    row = db.query(RuleSystem).filter(RuleSystem.id == rule_system_id).first()
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Rule system not found")
    return get_rule_system(row.slug)


class StatDefinitionOut(BaseModel):
    id: int; slug: str; name: str; abbreviation: str
    stat_type: str; has_modifier: bool; modifier_formula: str | None; sort_order: int
    model_config = {"from_attributes": True}


class SkillDefinitionOut(BaseModel):
    id: int; slug: str; name: str; governing_stat_id: int | None; sort_order: int
    model_config = {"from_attributes": True}


@router.get("", response_model=list[RuleSystemOut])
def list_rule_systems(db: DBSession = Depends(get_db)) -> list[RuleSystem]:
    return db.query(RuleSystem).order_by(RuleSystem.id).all()


@router.get("/{rule_system_id}/stat-definitions", response_model=list[StatDefinitionOut])
def list_stat_definitions(rule_system_id: int, db: DBSession = Depends(get_db)):
    if not db.query(RuleSystem).filter(RuleSystem.id == rule_system_id).first():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Rule system not found")
    return (
        db.query(StatDefinition)
        .filter(StatDefinition.rule_system_id == rule_system_id)
        .order_by(StatDefinition.sort_order)
        .all()
    )


@router.get("/{rule_system_id}/skill-definitions", response_model=list[SkillDefinitionOut])
def list_skill_definitions(rule_system_id: int, db: DBSession = Depends(get_db)):
    if not db.query(RuleSystem).filter(RuleSystem.id == rule_system_id).first():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Rule system not found")
    return (
        db.query(SkillDefinition)
        .filter(SkillDefinition.rule_system_id == rule_system_id)
        .order_by(SkillDefinition.sort_order)
        .all()
    )


# ── Hit chance (Combat Planner rework Task 4.7) ───────────────────────────────
# Thin wrappers over the rule system's own d20 math so the frontend never
# duplicates rule logic -- see AbstractRuleSystem.compute_hit_chance et al.

class HitChanceOut(BaseModel):
    hit_chance: float


class SuggestDefenseOut(BaseModel):
    defense: int


class SuggestAttackBonusOut(BaseModel):
    attack_bonus: int


@router.get("/{rule_system_id}/hit-chance", response_model=HitChanceOut)
def hit_chance(
    rule_system_id: int,
    attack_bonus: int = Query(...),
    defense: int = Query(...),
    db: DBSession = Depends(get_db),
):
    rs = _get_rule_system_impl(rule_system_id, db)
    return HitChanceOut(hit_chance=rs.compute_hit_chance(attack_bonus, defense))


@router.get("/{rule_system_id}/suggest-defense", response_model=SuggestDefenseOut)
def suggest_defense(
    rule_system_id: int,
    attack_bonus: int = Query(...),
    target_hit_chance: float = Query(..., ge=0.0, le=1.0),
    db: DBSession = Depends(get_db),
):
    rs = _get_rule_system_impl(rule_system_id, db)
    return SuggestDefenseOut(defense=rs.suggest_defense_for_hit_chance(attack_bonus, target_hit_chance))


@router.get("/{rule_system_id}/suggest-attack-bonus", response_model=SuggestAttackBonusOut)
def suggest_attack_bonus(
    rule_system_id: int,
    defense: int = Query(...),
    target_hit_chance: float = Query(..., ge=0.0, le=1.0),
    db: DBSession = Depends(get_db),
):
    rs = _get_rule_system_impl(rule_system_id, db)
    return SuggestAttackBonusOut(
        attack_bonus=rs.suggest_attack_bonus_for_hit_chance(defense, target_hit_chance)
    )


