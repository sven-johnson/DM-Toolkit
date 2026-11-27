import uuid as uuid_lib

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session as DBSession, selectinload

from ..auth import verify_token
from ..database import get_db
from ..models import (
    Check,
    CombatRoleArchetype,
    MonsterStatBlock,
    Roll,
    SavedEncounterMonster,
    Scene,
    SceneEnemy,
    SceneShopItem,
)
from ..monster_factory_schemas import CombatStatBlockOut
from ..monster_factory.services.saved_encounter_service import build_combat_stat_block
from ..schemas import (
    SceneEnemyCreate,
    SceneEnemyOut,
    SceneEnemyUpdate,
    SceneOut,
    SceneShopItemCreate,
    SceneShopItemOut,
    SceneShopItemUpdate,
    SceneUpdate,
)

# Eager-load chain for enemies with stat block data
_ENEMY_LOAD = (
    selectinload(Scene.enemies)
    .selectinload(SceneEnemy.saved_encounter_monster)
    .selectinload(SavedEncounterMonster.monster_stat_block)
    .selectinload(MonsterStatBlock.combat_role)
)

router = APIRouter()

SCENE_TYPES = {"story", "puzzle", "combat", "shop"}


@router.put("/{scene_id}", response_model=SceneOut)
def update_scene(
    scene_id: str,
    body: SceneUpdate,
    db: DBSession = Depends(get_db),
    _: str = Depends(verify_token),
) -> Scene:
    scene = db.query(Scene).filter(Scene.id == scene_id).first()
    if not scene:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scene not found")

    data = body.model_dump(exclude_none=True)

    new_type = data.get("scene_type")
    if new_type and new_type != scene.scene_type:
        if new_type not in SCENE_TYPES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid scene_type: {new_type}"
            )
        if new_type != "combat":
            db.query(SceneEnemy).filter(SceneEnemy.scene_id == scene_id).delete(synchronize_session=False)
        if new_type != "shop":
            db.query(SceneShopItem).filter(SceneShopItem.scene_id == scene_id).delete(synchronize_session=False)
        if new_type != "puzzle":
            scene.puzzle_clues = None
            scene.puzzle_solution = None

    for key, value in data.items():
        setattr(scene, key, value)

    db.commit()
    scene = (
        db.query(Scene)
        .options(
            selectinload(Scene.checks).selectinload(Check.rolls),
            _ENEMY_LOAD,
            selectinload(Scene.shop_items),
        )
        .filter(Scene.id == scene_id)
        .first()
    )
    return scene


@router.delete("/{scene_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_scene(
    scene_id: str,
    db: DBSession = Depends(get_db),
    _: str = Depends(verify_token),
) -> None:
    scene = db.query(Scene).filter(Scene.id == scene_id).first()
    if not scene:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scene not found")
    db.delete(scene)
    db.commit()


# ---------------------------------------------------------------------------
# Enemies
# ---------------------------------------------------------------------------


@router.post(
    "/{scene_id}/enemies",
    response_model=SceneEnemyOut,
    status_code=status.HTTP_201_CREATED,
)
def add_enemy(
    scene_id: str,
    body: SceneEnemyCreate,
    db: DBSession = Depends(get_db),
    _: str = Depends(verify_token),
) -> SceneEnemy:
    scene = db.query(Scene).filter(Scene.id == scene_id).first()
    if not scene:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scene not found")
    order_index = (
        db.query(func.coalesce(func.max(SceneEnemy.order_index), -1))
        .filter(SceneEnemy.scene_id == scene_id)
        .scalar() + 1
    )
    enemy = SceneEnemy(
        id=str(uuid_lib.uuid4()),
        scene_id=scene_id,
        order_index=order_index,
        **body.model_dump(),
    )
    db.add(enemy)
    db.commit()
    db.refresh(enemy)
    return enemy


@router.put("/{scene_id}/enemies/{enemy_id}", response_model=SceneEnemyOut)
def update_enemy(
    scene_id: str,
    enemy_id: str,
    body: SceneEnemyUpdate,
    db: DBSession = Depends(get_db),
    _: str = Depends(verify_token),
) -> SceneEnemy:
    enemy = (
        db.query(SceneEnemy)
        .filter(SceneEnemy.id == enemy_id, SceneEnemy.scene_id == scene_id)
        .first()
    )
    if not enemy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enemy not found")

    data = body.model_dump(exclude_none=True)

    # Validate saved_encounter_monster_id FK if being set
    if "saved_encounter_monster_id" in data:
        sem_id = data["saved_encounter_monster_id"]
        if sem_id is not None:
            exists = db.query(SavedEncounterMonster).filter(
                SavedEncounterMonster.id == sem_id
            ).first()
            if not exists:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"SavedEncounterMonster {sem_id!r} not found",
                )
        enemy.saved_encounter_monster_id = sem_id
        data.pop("saved_encounter_monster_id")

    for key, value in data.items():
        setattr(enemy, key, value)

    db.commit()

    # Reload with stat block relationships for response
    enemy = (
        db.query(SceneEnemy)
        .options(
            selectinload(SceneEnemy.saved_encounter_monster)
            .selectinload(SavedEncounterMonster.monster_stat_block)
            .selectinload(MonsterStatBlock.combat_role)
        )
        .filter(SceneEnemy.id == enemy_id)
        .first()
    )
    return enemy


@router.get("/{scene_id}/enemies/{enemy_id}/stat-block", response_model=CombatStatBlockOut)
def get_enemy_stat_block(
    scene_id: str,
    enemy_id: str,
    db: DBSession = Depends(get_db),
    _: str = Depends(verify_token),
) -> CombatStatBlockOut:
    """The override-resolved stat block for the planned combat entry this
    enemy is linked to (Combat Planner rework Task 5.2)."""
    enemy = (
        db.query(SceneEnemy)
        .options(
            selectinload(SceneEnemy.saved_encounter_monster)
            .selectinload(SavedEncounterMonster.monster_stat_block)
            .selectinload(MonsterStatBlock.combat_role)
        )
        .filter(SceneEnemy.id == enemy_id, SceneEnemy.scene_id == scene_id)
        .first()
    )
    if not enemy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enemy not found")
    if not enemy.saved_encounter_monster or not enemy.saved_encounter_monster.monster_stat_block:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No stat block linked to this enemy",
        )
    return build_combat_stat_block(enemy.saved_encounter_monster, db)


@router.delete("/{scene_id}/enemies/{enemy_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_enemy(
    scene_id: str,
    enemy_id: str,
    db: DBSession = Depends(get_db),
    _: str = Depends(verify_token),
) -> None:
    enemy = (
        db.query(SceneEnemy)
        .filter(SceneEnemy.id == enemy_id, SceneEnemy.scene_id == scene_id)
        .first()
    )
    if not enemy:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enemy not found")
    db.delete(enemy)
    db.commit()


# ---------------------------------------------------------------------------
# Shop items
# ---------------------------------------------------------------------------


@router.post(
    "/{scene_id}/shop-items",
    response_model=SceneShopItemOut,
    status_code=status.HTTP_201_CREATED,
)
def add_shop_item(
    scene_id: str,
    body: SceneShopItemCreate,
    db: DBSession = Depends(get_db),
    _: str = Depends(verify_token),
) -> SceneShopItem:
    scene = db.query(Scene).filter(Scene.id == scene_id).first()
    if not scene:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Scene not found")
    order_index = (
        db.query(func.coalesce(func.max(SceneShopItem.order_index), -1))
        .filter(SceneShopItem.scene_id == scene_id)
        .scalar() + 1
    )
    item = SceneShopItem(
        id=str(uuid_lib.uuid4()),
        scene_id=scene_id,
        order_index=order_index,
        **body.model_dump(),
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.put("/{scene_id}/shop-items/{item_id}", response_model=SceneShopItemOut)
def update_shop_item(
    scene_id: str,
    item_id: str,
    body: SceneShopItemUpdate,
    db: DBSession = Depends(get_db),
    _: str = Depends(verify_token),
) -> SceneShopItem:
    item = (
        db.query(SceneShopItem)
        .filter(SceneShopItem.id == item_id, SceneShopItem.scene_id == scene_id)
        .first()
    )
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shop item not found")
    for key, value in body.model_dump(exclude_none=True).items():
        setattr(item, key, value)
    db.commit()
    db.refresh(item)
    return item


@router.delete("/{scene_id}/shop-items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_shop_item(
    scene_id: str,
    item_id: str,
    db: DBSession = Depends(get_db),
    _: str = Depends(verify_token),
) -> None:
    item = (
        db.query(SceneShopItem)
        .filter(SceneShopItem.id == item_id, SceneShopItem.scene_id == scene_id)
        .first()
    )
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shop item not found")
    db.delete(item)
    db.commit()
