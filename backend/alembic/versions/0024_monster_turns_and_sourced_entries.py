"""line items reference damage sources, turns generalize to monsters

Revision ID: 0024
Revises: 0023
Create Date: 2026-11-23
"""

import sqlalchemy as sa
from alembic import op

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None

_OLD_TURN_TYPE_ENUM = sa.Enum("nova", "sustained", "variant", name="turn_type_enum")


def upgrade() -> None:
    # ── character_combat_turn_line_items: source-backed entries ──────────────
    op.add_column(
        "character_combat_turn_line_items",
        sa.Column(
            "damage_source_id", sa.Integer,
            sa.ForeignKey("damage_sources.id", name="fk_line_item_damage_source", ondelete="RESTRICT"),
            nullable=True,
        ),
    )
    op.add_column(
        "character_combat_turn_line_items",
        sa.Column("quantity", sa.Integer, nullable=False, server_default="1"),
    )
    op.alter_column(
        "character_combat_turn_line_items", "name",
        existing_type=sa.String(100), nullable=True,
    )
    op.alter_column(
        "character_combat_turn_line_items", "average_damage",
        existing_type=sa.Float, nullable=True,
    )
    op.create_check_constraint(
        "ck_line_item_quantity", "character_combat_turn_line_items", "quantity >= 1",
    )
    op.create_check_constraint(
        "ck_line_item_source_or_manual", "character_combat_turn_line_items",
        "(damage_source_id IS NOT NULL) OR (name IS NOT NULL AND average_damage IS NOT NULL)",
    )

    # ── character_combat_turns: generalize to monster owners ─────────────────
    op.add_column(
        "character_combat_turns",
        sa.Column(
            "monster_stat_block_id", sa.String(36),
            sa.ForeignKey("monster_stat_blocks.id", name="fk_combat_turn_monster", ondelete="CASCADE"),
            nullable=True,
        ),
    )
    op.alter_column(
        "character_combat_turns", "character_id",
        existing_type=sa.String(36), nullable=True,
    )
    op.alter_column(
        "character_combat_turns", "turn_type",
        existing_type=_OLD_TURN_TYPE_ENUM, type_=sa.String(20), nullable=False,
    )
    op.create_check_constraint(
        "ck_combat_turn_one_owner", "character_combat_turns",
        "(character_id IS NOT NULL AND monster_stat_block_id IS NULL) OR "
        "(character_id IS NULL AND monster_stat_block_id IS NOT NULL)",
    )
    op.create_check_constraint(
        "ck_combat_turn_type_matches_owner", "character_combat_turns",
        "(character_id IS NOT NULL AND turn_type IN ('nova', 'sustained', 'variant')) OR "
        "(monster_stat_block_id IS NOT NULL AND turn_type IN ('standard', 'variant'))",
    )

    # ── monster_stat_blocks: auto/manual primary turn mode ────────────────────
    op.add_column(
        "monster_stat_blocks",
        sa.Column("primary_turn_mode", sa.String(10), nullable=False, server_default="auto"),
    )
    op.create_check_constraint(
        "ck_monster_primary_turn_mode", "monster_stat_blocks",
        "primary_turn_mode IN ('auto', 'manual')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_monster_primary_turn_mode", "monster_stat_blocks", type_="check")
    op.drop_column("monster_stat_blocks", "primary_turn_mode")

    op.drop_constraint("ck_combat_turn_type_matches_owner", "character_combat_turns", type_="check")
    op.drop_constraint("ck_combat_turn_one_owner", "character_combat_turns", type_="check")
    op.alter_column(
        "character_combat_turns", "turn_type",
        existing_type=sa.String(20), type_=_OLD_TURN_TYPE_ENUM, nullable=False,
    )
    op.alter_column(
        "character_combat_turns", "character_id",
        existing_type=sa.String(36), nullable=False,
    )
    op.drop_constraint("fk_combat_turn_monster", "character_combat_turns", type_="foreignkey")
    op.drop_column("character_combat_turns", "monster_stat_block_id")

    op.drop_constraint("ck_line_item_source_or_manual", "character_combat_turn_line_items", type_="check")
    op.drop_constraint("ck_line_item_quantity", "character_combat_turn_line_items", type_="check")
    op.alter_column(
        "character_combat_turn_line_items", "average_damage",
        existing_type=sa.Float, nullable=False,
    )
    op.alter_column(
        "character_combat_turn_line_items", "name",
        existing_type=sa.String(100), nullable=False,
    )
    op.drop_column("character_combat_turn_line_items", "quantity")
    op.drop_constraint("fk_line_item_damage_source", "character_combat_turn_line_items", type_="foreignkey")
    op.drop_column("character_combat_turn_line_items", "damage_source_id")
