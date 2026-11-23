"""combat difficulty presets, saved encounter budget fields, template shares

Revision ID: 0025
Revises: 0024
Create Date: 2026-11-23
"""

import uuid

import sqlalchemy as sa
from alembic import op

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None

# name, sort_order, nova_rounds, sustained_rounds, tpk_rounds, player_hit_pct, monster_hit_pct
_PRESETS = [
    ("Easy", 0, 1.0, 1.0, 8.0, 65, 50),
    ("Medium", 1, 1.0, 2.0, 6.0, 55, 60),
    ("Hard", 2, 2.0, 2.0, 4.5, 50, 65),
    ("Lethal", 3, 2.0, 3.0, 3.0, 45, 70),
]

# The Medium preset's values back existing saved_encounters rows.
_MEDIUM_NOVA = "1.0"
_MEDIUM_SUSTAINED = "2.0"
_MEDIUM_TPK = "6.0"
_MEDIUM_PLAYER_HIT_PCT = "55"
_MEDIUM_MONSTER_HIT_PCT = "60"


def upgrade() -> None:
    # ── combat_difficulty_presets ─────────────────────────────────────────────
    op.create_table(
        "combat_difficulty_presets",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("gm_profile_id", sa.String(36), sa.ForeignKey("gm_profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(50), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("nova_rounds", sa.Numeric(4, 1), nullable=False),
        sa.Column("sustained_rounds", sa.Numeric(4, 1), nullable=False),
        sa.Column("tpk_rounds", sa.Numeric(4, 1), nullable=False),
        sa.Column("target_player_hit_pct", sa.Integer(), nullable=False),
        sa.Column("target_monster_hit_pct", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), onupdate=sa.func.now()),
        sa.CheckConstraint("target_player_hit_pct BETWEEN 5 AND 95", name="ck_preset_target_player_hit_pct"),
        sa.CheckConstraint("target_monster_hit_pct BETWEEN 5 AND 95", name="ck_preset_target_monster_hit_pct"),
        sa.CheckConstraint("nova_rounds > 0", name="ck_preset_nova_rounds"),
        sa.CheckConstraint("sustained_rounds > 0", name="ck_preset_sustained_rounds"),
        sa.CheckConstraint("tpk_rounds > 0", name="ck_preset_tpk_rounds"),
    )

    bind = op.get_bind()
    profile_ids = [row[0] for row in bind.execute(sa.text("SELECT id FROM gm_profiles")).fetchall()]
    for profile_id in profile_ids:
        for name, sort_order, nova, sustained, tpk, player_pct, monster_pct in _PRESETS:
            op.execute(
                f"INSERT INTO combat_difficulty_presets (id, gm_profile_id, name, sort_order, nova_rounds,"
                f" sustained_rounds, tpk_rounds, target_player_hit_pct, target_monster_hit_pct)"
                f" VALUES ('{uuid.uuid4()}', '{profile_id}', '{name}', {sort_order}, {nova}, {sustained}, {tpk},"
                f" {player_pct}, {monster_pct})"
            )

    # ── saved_encounters: budget, preset reference, notes, status ────────────
    op.add_column(
        "saved_encounters",
        sa.Column(
            "preset_id", sa.String(36),
            sa.ForeignKey("combat_difficulty_presets.id", name="fk_saved_encounter_preset", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "saved_encounters",
        sa.Column(
            "campaign_id", sa.String(36),
            sa.ForeignKey("campaigns.id", name="fk_saved_encounter_campaign", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column("saved_encounters", sa.Column("party_avg_attack_bonus", sa.Float(), nullable=True))
    op.add_column(
        "saved_encounters",
        sa.Column("nova_rounds", sa.Numeric(4, 1), nullable=False, server_default=_MEDIUM_NOVA),
    )
    op.add_column(
        "saved_encounters",
        sa.Column("sustained_rounds", sa.Numeric(4, 1), nullable=False, server_default=_MEDIUM_SUSTAINED),
    )
    op.add_column(
        "saved_encounters",
        sa.Column("tpk_rounds", sa.Numeric(4, 1), nullable=False, server_default=_MEDIUM_TPK),
    )
    op.add_column(
        "saved_encounters",
        sa.Column("target_player_hit_pct", sa.Integer(), nullable=False, server_default=_MEDIUM_PLAYER_HIT_PCT),
    )
    op.add_column(
        "saved_encounters",
        sa.Column("target_monster_hit_pct", sa.Integer(), nullable=False, server_default=_MEDIUM_MONSTER_HIT_PCT),
    )
    op.add_column("saved_encounters", sa.Column("baseline_ac", sa.Integer(), nullable=True))
    op.add_column(
        "saved_encounters",
        sa.Column("balance_mode", sa.String(30), nullable=False, server_default="white_box"),
    )
    op.add_column("saved_encounters", sa.Column("model_adjustments", sa.JSON(), nullable=True))
    op.add_column("saved_encounters", sa.Column("notes", sa.Text(), nullable=True))
    op.add_column(
        "saved_encounters",
        sa.Column("status", sa.String(10), nullable=False, server_default="draft"),
    )
    op.create_check_constraint(
        "ck_saved_encounter_target_player_hit_pct", "saved_encounters", "target_player_hit_pct BETWEEN 5 AND 95",
    )
    op.create_check_constraint(
        "ck_saved_encounter_target_monster_hit_pct", "saved_encounters", "target_monster_hit_pct BETWEEN 5 AND 95",
    )
    op.create_check_constraint(
        "ck_saved_encounter_balance_mode", "saved_encounters", "balance_mode = 'white_box'",
    )
    op.create_check_constraint(
        "ck_saved_encounter_status", "saved_encounters", "status IN ('draft', 'ready')",
    )
    op.create_check_constraint("ck_saved_encounter_nova_rounds", "saved_encounters", "nova_rounds > 0")
    op.create_check_constraint("ck_saved_encounter_sustained_rounds", "saved_encounters", "sustained_rounds > 0")
    op.create_check_constraint("ck_saved_encounter_tpk_rounds", "saved_encounters", "tpk_rounds > 0")

    # ── saved_encounter_monsters: per-combat overrides ────────────────────────
    op.add_column("saved_encounter_monsters", sa.Column("hp_each", sa.Integer(), nullable=True))
    op.add_column("saved_encounter_monsters", sa.Column("ac_override", sa.Integer(), nullable=True))
    op.add_column("saved_encounter_monsters", sa.Column("attack_bonus_override", sa.Integer(), nullable=True))
    op.add_column("saved_encounter_monsters", sa.Column("name_override", sa.String(255), nullable=True))
    op.add_column("saved_encounter_monsters", sa.Column("damage_override", sa.Float(), nullable=True))
    op.add_column(
        "saved_encounter_monsters",
        sa.Column("hp_locked", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("saved_encounter_monsters", sa.Column("notes", sa.Text(), nullable=True))
    op.create_check_constraint(
        "ck_saved_encounter_monster_hp_each", "saved_encounter_monsters", "hp_each IS NULL OR hp_each >= 1",
    )

    # ── encounter_template_slots: quickstart shares ───────────────────────────
    op.add_column("encounter_template_slots", sa.Column("label", sa.String(255), nullable=True))
    op.add_column("encounter_template_slots", sa.Column("hp_share_pct", sa.Integer(), nullable=True))
    op.add_column("encounter_template_slots", sa.Column("damage_share_pct", sa.Integer(), nullable=True))
    op.add_column("encounter_template_slots", sa.Column("attacks_per_round", sa.Integer(), nullable=True))
    op.create_check_constraint(
        "ck_template_slot_hp_share_pct", "encounter_template_slots",
        "hp_share_pct IS NULL OR hp_share_pct BETWEEN 0 AND 100",
    )
    op.create_check_constraint(
        "ck_template_slot_damage_share_pct", "encounter_template_slots",
        "damage_share_pct IS NULL OR damage_share_pct BETWEEN 0 AND 100",
    )
    op.create_check_constraint(
        "ck_template_slot_attacks_per_round", "encounter_template_slots",
        "attacks_per_round IS NULL OR attacks_per_round >= 1",
    )

    # ── warning_settings: budget tolerance ────────────────────────────────────
    op.add_column(
        "warning_settings",
        sa.Column("budget_tolerance_pct", sa.Integer(), nullable=False, server_default="10"),
    )
    op.create_check_constraint(
        "ck_warning_budget_tolerance_pct", "warning_settings", "budget_tolerance_pct >= 0",
    )


def downgrade() -> None:
    op.drop_constraint("ck_warning_budget_tolerance_pct", "warning_settings", type_="check")
    op.drop_column("warning_settings", "budget_tolerance_pct")

    op.drop_constraint("ck_template_slot_attacks_per_round", "encounter_template_slots", type_="check")
    op.drop_constraint("ck_template_slot_damage_share_pct", "encounter_template_slots", type_="check")
    op.drop_constraint("ck_template_slot_hp_share_pct", "encounter_template_slots", type_="check")
    op.drop_column("encounter_template_slots", "attacks_per_round")
    op.drop_column("encounter_template_slots", "damage_share_pct")
    op.drop_column("encounter_template_slots", "hp_share_pct")
    op.drop_column("encounter_template_slots", "label")

    op.drop_constraint("ck_saved_encounter_monster_hp_each", "saved_encounter_monsters", type_="check")
    op.drop_column("saved_encounter_monsters", "notes")
    op.drop_column("saved_encounter_monsters", "hp_locked")
    op.drop_column("saved_encounter_monsters", "damage_override")
    op.drop_column("saved_encounter_monsters", "name_override")
    op.drop_column("saved_encounter_monsters", "attack_bonus_override")
    op.drop_column("saved_encounter_monsters", "ac_override")
    op.drop_column("saved_encounter_monsters", "hp_each")

    op.drop_constraint("ck_saved_encounter_tpk_rounds", "saved_encounters", type_="check")
    op.drop_constraint("ck_saved_encounter_sustained_rounds", "saved_encounters", type_="check")
    op.drop_constraint("ck_saved_encounter_nova_rounds", "saved_encounters", type_="check")
    op.drop_constraint("ck_saved_encounter_status", "saved_encounters", type_="check")
    op.drop_constraint("ck_saved_encounter_balance_mode", "saved_encounters", type_="check")
    op.drop_constraint("ck_saved_encounter_target_monster_hit_pct", "saved_encounters", type_="check")
    op.drop_constraint("ck_saved_encounter_target_player_hit_pct", "saved_encounters", type_="check")
    op.drop_column("saved_encounters", "status")
    op.drop_column("saved_encounters", "notes")
    op.drop_column("saved_encounters", "model_adjustments")
    op.drop_column("saved_encounters", "balance_mode")
    op.drop_column("saved_encounters", "baseline_ac")
    op.drop_column("saved_encounters", "target_monster_hit_pct")
    op.drop_column("saved_encounters", "target_player_hit_pct")
    op.drop_column("saved_encounters", "tpk_rounds")
    op.drop_column("saved_encounters", "sustained_rounds")
    op.drop_column("saved_encounters", "nova_rounds")
    op.drop_column("saved_encounters", "party_avg_attack_bonus")
    op.drop_constraint("fk_saved_encounter_campaign", "saved_encounters", type_="foreignkey")
    op.drop_column("saved_encounters", "campaign_id")
    op.drop_constraint("fk_saved_encounter_preset", "saved_encounters", type_="foreignkey")
    op.drop_column("saved_encounters", "preset_id")

    op.drop_table("combat_difficulty_presets")
