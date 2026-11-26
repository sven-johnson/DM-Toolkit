from datetime import date as DateType
from datetime import datetime
from typing import Optional

from typing import Any

from pydantic import BaseModel, EmailStr, model_validator


# ---------------------------------------------------------------------------
# Character
# ---------------------------------------------------------------------------


class CharacterCreate(BaseModel):
    name: str = ""
    char_class: str = ""
    subclass: str = ""
    level: int = 1
    str_score: int = 10
    dex_score: int = 10
    con_score: int = 10
    int_score: int = 10
    wis_score: int = 10
    cha_score: int = 10
    str_mod: int = 0
    dex_mod: int = 0
    con_mod: int = 0
    int_mod: int = 0
    wis_mod: int = 0
    cha_mod: int = 0
    acrobatics: int = 0
    animal_handling: int = 0
    arcana: int = 0
    athletics: int = 0
    deception: int = 0
    history: int = 0
    insight: int = 0
    intimidation: int = 0
    investigation: int = 0
    medicine: int = 0
    nature: int = 0
    perception: int = 0
    performance: int = 0
    persuasion: int = 0
    religion: int = 0
    sleight_of_hand: int = 0
    stealth: int = 0
    survival: int = 0
    str_save: int = 0
    dex_save: int = 0
    con_save: int = 0
    int_save: int = 0
    wis_save: int = 0
    cha_save: int = 0
    ac: int = 10
    max_hp: int = 1
    nova_damage: int = 0


class CharacterUpdate(BaseModel):
    name: Optional[str] = None
    char_class: Optional[str] = None
    subclass: Optional[str] = None
    level: Optional[int] = None
    str_score: Optional[int] = None
    dex_score: Optional[int] = None
    con_score: Optional[int] = None
    int_score: Optional[int] = None
    wis_score: Optional[int] = None
    cha_score: Optional[int] = None
    str_mod: Optional[int] = None
    dex_mod: Optional[int] = None
    con_mod: Optional[int] = None
    int_mod: Optional[int] = None
    wis_mod: Optional[int] = None
    cha_mod: Optional[int] = None
    acrobatics: Optional[int] = None
    animal_handling: Optional[int] = None
    arcana: Optional[int] = None
    athletics: Optional[int] = None
    deception: Optional[int] = None
    history: Optional[int] = None
    insight: Optional[int] = None
    intimidation: Optional[int] = None
    investigation: Optional[int] = None
    medicine: Optional[int] = None
    nature: Optional[int] = None
    perception: Optional[int] = None
    performance: Optional[int] = None
    persuasion: Optional[int] = None
    religion: Optional[int] = None
    sleight_of_hand: Optional[int] = None
    stealth: Optional[int] = None
    survival: Optional[int] = None
    str_save: Optional[int] = None
    dex_save: Optional[int] = None
    con_save: Optional[int] = None
    int_save: Optional[int] = None
    wis_save: Optional[int] = None
    cha_save: Optional[int] = None
    ac: Optional[int] = None
    max_hp: Optional[int] = None
    nova_damage: Optional[int] = None


class CharacterOut(BaseModel):
    id: str
    campaign_id: str
    name: str
    char_class: str
    subclass: str
    level: int
    str_score: int
    dex_score: int
    con_score: int
    int_score: int
    wis_score: int
    cha_score: int
    str_mod: int
    dex_mod: int
    con_mod: int
    int_mod: int
    wis_mod: int
    cha_mod: int
    acrobatics: int
    animal_handling: int
    arcana: int
    athletics: int
    deception: int
    history: int
    insight: int
    intimidation: int
    investigation: int
    medicine: int
    nature: int
    perception: int
    performance: int
    persuasion: int
    religion: int
    sleight_of_hand: int
    stealth: int
    survival: int
    str_save: int
    dex_save: int
    con_save: int
    int_save: int
    wis_save: int
    cha_save: int
    ac: int
    max_hp: int
    nova_damage: int

    model_config = {"from_attributes": True}


# ---------------------------------------------------------------------------
# Roll
# ---------------------------------------------------------------------------


class RollUpsert(BaseModel):
    die_result: int


class RollOut(BaseModel):
    id: str
    check_id: str
    character_id: str
    die_result: int

    model_config = {"from_attributes": True}


class SessionRollOut(BaseModel):
    id: str
    check_id: str
    character_id: str
    die_result: int
    check_type: str
    subtype: str
    dc: int

    model_config = {"from_attributes": True}


class RollHistoryItem(BaseModel):
    id: str
    die_result: int
    character_id: str
    check_id: str
    check_type: str
    subtype: str
    dc: int
    character_ids: list[str]
    scene_id: str
    scene_title: str
    session_id: Optional[str] = None
    session_title: Optional[str] = None

    model_config = {"from_attributes": True}


# ---------------------------------------------------------------------------
# Check
# ---------------------------------------------------------------------------


class CheckCreate(BaseModel):
    scene_id: str
    check_type: str
    subtype: str
    dc: int = 10
    character_ids: list[str] = []


class CheckUpdate(BaseModel):
    check_type: Optional[str] = None
    subtype: Optional[str] = None
    dc: Optional[int] = None
    character_ids: Optional[list[str]] = None
    order_index: Optional[int] = None


class CheckOut(BaseModel):
    id: str
    scene_id: str
    check_type: str
    subtype: str
    dc: int
    character_ids: list[str]
    order_index: int

    model_config = {"from_attributes": True}


class CheckWithRolls(CheckOut):
    rolls: list[RollOut] = []


# ---------------------------------------------------------------------------
# Scene enemies & shop items
# ---------------------------------------------------------------------------


class SceneEnemyCreate(BaseModel):
    name: str = ""
    quantity: int = 1
    saved_encounter_monster_id: Optional[str] = None
    attached_saved_encounter_id: Optional[str] = None
    attached_encounter_updated_at: Optional[datetime] = None


class SceneEnemyUpdate(BaseModel):
    name: Optional[str] = None
    quantity: Optional[int] = None
    saved_encounter_monster_id: Optional[str] = None
    attached_saved_encounter_id: Optional[str] = None
    attached_encounter_updated_at: Optional[datetime] = None


class StatBlockSummary(BaseModel):
    id: str
    name: str
    hp: int
    ac: int
    is_boss: bool
    combat_role_name: str


class SceneEnemyOut(BaseModel):
    id: str
    scene_id: str
    name: str
    quantity: int
    order_index: int
    saved_encounter_monster_id: Optional[str] = None
    attached_saved_encounter_id: Optional[str] = None
    attached_encounter_updated_at: Optional[datetime] = None
    stat_block_summary: Optional[StatBlockSummary] = None

    model_config = {"from_attributes": True}

    @model_validator(mode="before")
    @classmethod
    def _extract_stat_block_summary(cls, data: Any) -> Any:
        # Only process ORM objects (dicts pass through unchanged)
        if isinstance(data, dict) or not hasattr(data, "__tablename__"):
            return data

        result: dict[str, Any] = {
            "id": data.id,
            "scene_id": data.scene_id,
            "name": data.name,
            "quantity": data.quantity,
            "order_index": data.order_index,
            "saved_encounter_monster_id": data.saved_encounter_monster_id,
            "attached_saved_encounter_id": data.attached_saved_encounter_id,
            "attached_encounter_updated_at": data.attached_encounter_updated_at,
            "stat_block_summary": None,
        }

        sem = getattr(data, "saved_encounter_monster", None)
        if sem is not None:
            sb = getattr(sem, "monster_stat_block", None)
            if sb is not None:
                role = getattr(sb, "combat_role", None)
                result["stat_block_summary"] = {
                    "id": sb.id,
                    "name": sb.name,
                    "hp": sb.hp,
                    "ac": sb.ac,
                    "is_boss": sb.is_boss,
                    "combat_role_name": role.name if role else "—",
                }

        return result


class SceneShopItemCreate(BaseModel):
    name: str = ""
    description: str = ""
    price: int = 0
    currency: str = "gold"


class SceneShopItemUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    price: Optional[int] = None
    currency: Optional[str] = None


class SceneShopItemOut(BaseModel):
    id: str
    scene_id: str
    name: str
    description: Optional[str]
    price: int
    currency: str
    order_index: int

    model_config = {"from_attributes": True}


# ---------------------------------------------------------------------------
# Scene
# ---------------------------------------------------------------------------


class SceneCreate(BaseModel):
    title: str
    body: str = ""
    dm_notes: str = ""
    scene_type: str = "story"


class SceneUpdate(BaseModel):
    title: Optional[str] = None
    body: Optional[str] = None
    dm_notes: Optional[str] = None
    scene_type: Optional[str] = None
    puzzle_clues: Optional[str] = None
    puzzle_solution: Optional[str] = None
    music_cue: Optional[str] = None


class SceneOut(BaseModel):
    id: str
    storyline_id: str
    title: str
    body: str
    dm_notes: Optional[str]
    scene_type: str
    puzzle_clues: Optional[str]
    puzzle_solution: Optional[str]
    music_cue: Optional[str]
    order_index: int
    created_at: datetime
    updated_at: datetime
    checks: list[CheckWithRolls] = []
    enemies: list[SceneEnemyOut] = []
    shop_items: list[SceneShopItemOut] = []

    model_config = {"from_attributes": True}


# ---------------------------------------------------------------------------
# Storyline
# ---------------------------------------------------------------------------


class StorylineCreate(BaseModel):
    title: str
    description: Optional[str] = None


class StorylineUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None


class StorylineOut(BaseModel):
    id: str
    campaign_id: str
    title: str
    description: Optional[str]
    order_index: int
    created_at: datetime

    model_config = {"from_attributes": True}


class StorylineWithScenes(StorylineOut):
    scenes: list[SceneOut] = []


# ---------------------------------------------------------------------------
# Session
# ---------------------------------------------------------------------------


class SessionCreate(BaseModel):
    title: str
    date: Optional[DateType] = None
    storyline_id: Optional[str] = None


class SessionUpdate(BaseModel):
    title: Optional[str] = None
    date: Optional[DateType] = None
    recap_notes: Optional[str] = None
    active_storyline_id: Optional[str] = None


class SessionOut(BaseModel):
    id: str
    campaign_id: str
    title: str
    date: Optional[DateType]
    recap_notes: Optional[str]
    active_storyline_id: Optional[str]
    created_at: datetime

    model_config = {"from_attributes": True}


class SessionWithScenes(SessionOut):
    scenes: list[SceneOut] = []


# ---------------------------------------------------------------------------
# Campaign
# ---------------------------------------------------------------------------


class RuleSystemOut(BaseModel):
    id: int
    slug: str
    name: str
    version: str
    is_default: bool

    model_config = {"from_attributes": True}


class CampaignCreate(BaseModel):
    name: str


class CampaignUpdate(BaseModel):
    name: Optional[str] = None
    rule_system_id: Optional[int] = None


class CampaignOut(BaseModel):
    id: str
    name: str
    created_at: datetime
    my_role: Optional[str] = None
    rule_system: Optional[RuleSystemOut] = None

    model_config = {"from_attributes": True}


class CampaignWithRelations(CampaignOut):
    storylines: list[StorylineOut] = []


class CampaignMemberOut(BaseModel):
    user_id: str
    username: str
    role: str
    created_at: datetime

    model_config = {"from_attributes": True}


class CampaignMemberUpsert(BaseModel):
    user_id: str
    role: str  # 'player' | 'game_master' | 'owner'


class UserOut(BaseModel):
    id: str
    username: str
    is_admin: bool

    model_config = {"from_attributes": True}


# ---------------------------------------------------------------------------
# Invites
# ---------------------------------------------------------------------------


class InviteCreate(BaseModel):
    email: EmailStr
    campaign_id: Optional[str] = None


class InviteOut(BaseModel):
    id: str
    email: str
    campaign_id: Optional[str]
    role: Optional[str]
    expires_at: datetime

    model_config = {"from_attributes": True}


class InviteStatusOut(BaseModel):
    mode: str
    email: str
    campaign_name: Optional[str]
    campaign_id: Optional[str]


class InviteRegisterRequest(BaseModel):
    email: EmailStr
    username: str
    password: str
    confirm_password: str


class InviteAcceptResponse(BaseModel):
    campaign_id: str


# ---------------------------------------------------------------------------
# Reorder
# ---------------------------------------------------------------------------


class SceneReorder(BaseModel):
    scene_ids: list[str]


class CheckReorder(BaseModel):
    check_ids: list[str]


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------


class LoginRequest(BaseModel):
    username: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class MeResponse(BaseModel):
    id: str
    username: str
    email: str
    is_admin: bool


class UpdateUsernameRequest(BaseModel):
    current_password: str
    new_username: str


class UpdateEmailRequest(BaseModel):
    current_password: str
    new_email: EmailStr


class UpdatePasswordRequest(BaseModel):
    current_password: str
    new_password: str
    confirm_password: str


# ---------------------------------------------------------------------------
# Wiki
# ---------------------------------------------------------------------------


class WikiArticleCreate(BaseModel):
    campaign_id: str
    title: str
    category: str = "other"
    location_subtype: Optional[str] = None
    is_stub: bool = False
    image_url: Optional[str] = None
    tags: Optional[list[str]] = None
    public_content: str = ""
    private_content: str = ""


class WikiArticleUpdate(BaseModel):
    title: str
    category: str
    location_subtype: Optional[str] = None
    is_stub: bool
    image_url: Optional[str]
    tags: Optional[list[str]]
    public_content: str
    private_content: str


class WikiArticleOut(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    campaign_id: str
    title: str
    category: str
    location_subtype: Optional[str] = None
    is_stub: bool
    image_url: Optional[str]
    tags: Optional[list[str]]
    public_content: str
    private_content: str
    created_at: datetime
    updated_at: datetime


class WikiSearchResult(BaseModel):
    id: str
    title: str
    category: str
    tags: Optional[list[str]] = None
    is_stub: bool
    snippet: Optional[str] = None


class WikiAssociationDisplay(BaseModel):
    id: str
    association_label: str
    other_article_id: str
    other_article_title: str
    other_article_category: str
    other_article_location_subtype: Optional[str] = None
    direction: str  # 'from' (this article is source) | 'to' (this article is target)


class WikiArticleDetail(WikiArticleOut):
    associations: list[WikiAssociationDisplay] = []


class WikiAddAssociationRequest(BaseModel):
    target_title: str
    target_category: str = "other"
    target_location_subtype: Optional[str] = None
    association_label: str


class WikiAddAssociationResult(BaseModel):
    association_id: str
    stub_created: bool
    stub_article_id: Optional[str] = None


class WikiAddAssociationAsTargetRequest(BaseModel):
    source_title: str
    source_category: str = "other"
    source_location_subtype: Optional[str] = None
    association_label: str


class WikiImportAssociation(BaseModel):
    target_title: str
    target_category: str = "other"
    association_label: str


class WikiImportArticle(BaseModel):
    title: str
    category: str = "other"
    is_stub: bool = False
    image_url: Optional[str] = None
    tags: Optional[list[str]] = None
    public_content: str = ""
    private_content: str = ""
    associations: list[WikiImportAssociation] = []


class WikiImportRequest(BaseModel):
    campaign_id: str
    articles: list[WikiImportArticle]


class WikiImportResult(BaseModel):
    created: int
    updated: int
    stubs_created: int
    errors: list[str]


class WikiExportAssociation(BaseModel):
    target_title: str
    target_category: str
    association_label: str


class WikiExportArticle(BaseModel):
    title: str
    category: str
    is_stub: bool
    image_url: Optional[str]
    tags: Optional[list[str]]
    public_content: str
    private_content: str
    associations: list[WikiExportAssociation]


class WikiExportResponse(BaseModel):
    campaign_id: str
    articles: list[WikiExportArticle]


# ---------------------------------------------------------------------------
# Storyline import/export
# ---------------------------------------------------------------------------


class StorylineExportEnemy(BaseModel):
    name: str
    quantity: int


class StorylineExportShopItem(BaseModel):
    name: str
    description: Optional[str] = None
    price: int
    currency: str


class StorylineExportScene(BaseModel):
    title: str
    body: str
    dm_notes: Optional[str] = None
    scene_type: str
    puzzle_clues: Optional[str] = None
    puzzle_solution: Optional[str] = None
    music_cue: Optional[str] = None
    enemies: list[StorylineExportEnemy] = []
    shop_items: list[StorylineExportShopItem] = []


class StorylineExportItem(BaseModel):
    title: str
    description: Optional[str] = None
    scenes: list[StorylineExportScene] = []


class StorylineExportResponse(BaseModel):
    campaign_id: str
    storylines: list[StorylineExportItem]


# Import uses the same scene/storyline shape as export
class StorylineImportScene(BaseModel):
    title: str
    body: str = ""
    dm_notes: Optional[str] = None
    scene_type: str = "story"
    puzzle_clues: Optional[str] = None
    puzzle_solution: Optional[str] = None
    music_cue: Optional[str] = None
    enemies: list[StorylineExportEnemy] = []
    shop_items: list[StorylineExportShopItem] = []


class StorylineImportItem(BaseModel):
    title: str
    description: Optional[str] = None
    scenes: list[StorylineImportScene] = []


class StorylineImportRequest(BaseModel):
    campaign_id: str
    storylines: list[StorylineImportItem]


class StorylineImportResult(BaseModel):
    storylines_created: int
    storylines_updated: int
    scenes_created: int
    scenes_updated: int
    errors: list[str] = []


# ---------------------------------------------------------------------------
# Combat Planner — Damage Source (Task 1.1)
# ---------------------------------------------------------------------------


class DamageSourceCreate(BaseModel):
    """Body for the nested create endpoints (character- or monster-owned).

    The owner (character_id / monster_stat_block_id) comes from the URL path,
    not the body -- there is exactly one owning route per source.
    """

    name: str
    kind: Optional[str] = None
    usage_type: str = "at_will"
    damage_dice_count: int = 1
    damage_die_size: int = 6
    flat_modifier: int = 0
    average_override: Optional[float] = None
    damage_type: Optional[str] = None
    range_text: Optional[str] = None
    attack_bonus: Optional[int] = None
    save_dc: Optional[int] = None
    save_ability: Optional[str] = None
    notes: Optional[str] = None
    sort_order: int = 0


class DamageSourceUpdate(BaseModel):
    name: Optional[str] = None
    kind: Optional[str] = None
    usage_type: Optional[str] = None
    damage_dice_count: Optional[int] = None
    damage_die_size: Optional[int] = None
    flat_modifier: Optional[int] = None
    average_override: Optional[float] = None
    damage_type: Optional[str] = None
    range_text: Optional[str] = None
    attack_bonus: Optional[int] = None
    save_dc: Optional[int] = None
    save_ability: Optional[str] = None
    notes: Optional[str] = None
    sort_order: Optional[int] = None


class DamageSourceRead(BaseModel):
    id: int
    character_id: Optional[str]
    monster_stat_block_id: Optional[str]
    name: str
    kind: Optional[str]
    usage_type: str
    damage_dice_count: int
    damage_die_size: int
    flat_modifier: int
    average_override: Optional[float]
    damage_type: Optional[str]
    range_text: Optional[str]
    attack_bonus: Optional[int]
    save_dc: Optional[int]
    save_ability: Optional[str]
    notes: Optional[str]
    sort_order: int
    average_damage: float
    dice_notation: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class DamageSourceUsageTurn(BaseModel):
    turn_id: int
    turn_name: str
    turn_type: str
    quantity: int


class DamageSourceUsageEncounter(BaseModel):
    encounter_id: str
    name: str


class DamageSourceUsageOut(BaseModel):
    """Everything referencing a damage source (Task 3.1).

    saved_encounters is always empty for character-owned sources -- a saved
    encounter only stores monster_stat_block_id, with no per-encounter turn
    pinning, so it only applies to monster-owned sources.
    """

    turns: list[DamageSourceUsageTurn]
    saved_encounters: list[DamageSourceUsageEncounter] = []
