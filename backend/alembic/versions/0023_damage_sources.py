"""create damage_sources table

Revision ID: 0023
Revises: 0022
Create Date: 2026-11-23
"""

import sqlalchemy as sa
from alembic import op

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "damage_sources",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("character_id", sa.String(36), nullable=True),
        sa.Column("monster_stat_block_id", sa.String(36), nullable=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("kind", sa.String(50), nullable=True),
        sa.Column("usage_type", sa.String(20), nullable=False, server_default="at_will"),
        sa.Column("damage_dice_count", sa.Integer, nullable=False, server_default="1"),
        sa.Column("damage_die_size", sa.Integer, nullable=False, server_default="6"),
        sa.Column("flat_modifier", sa.Integer, nullable=False, server_default="0"),
        sa.Column("average_override", sa.Float, nullable=True),
        sa.Column("damage_type", sa.String(50), nullable=True),
        sa.Column("range_text", sa.String(50), nullable=True),
        sa.Column("attack_bonus", sa.Integer, nullable=True),
        sa.Column("save_dc", sa.Integer, nullable=True),
        sa.Column("save_ability", sa.String(20), nullable=True),
        sa.Column("notes", sa.Text, nullable=True),
        sa.Column("sort_order", sa.Integer, nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime, server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime, server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ["character_id"], ["characters.id"], name="fk_damage_source_character", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["monster_stat_block_id"], ["monster_stat_blocks.id"],
            name="fk_damage_source_monster", ondelete="CASCADE",
        ),
        sa.CheckConstraint(
            "usage_type IN ('at_will', 'recharge', 'limited', 'reaction', 'legendary', 'lair')",
            name="ck_damage_source_usage_type",
        ),
        sa.CheckConstraint("damage_dice_count >= 0", name="ck_damage_source_dice_count"),
        sa.CheckConstraint("damage_die_size BETWEEN 1 AND 100", name="ck_damage_source_die_size"),
        sa.CheckConstraint(
            "(character_id IS NOT NULL AND monster_stat_block_id IS NULL) OR "
            "(character_id IS NULL AND monster_stat_block_id IS NOT NULL)",
            name="ck_damage_source_one_owner",
        ),
        sa.UniqueConstraint("character_id", "name", name="uq_damage_source_character_name"),
        sa.UniqueConstraint("monster_stat_block_id", "name", name="uq_damage_source_monster_name"),
    )
    op.create_index("ix_damage_source_character_id", "damage_sources", ["character_id"])
    op.create_index("ix_damage_source_monster_stat_block_id", "damage_sources", ["monster_stat_block_id"])


def downgrade() -> None:
    op.drop_table("damage_sources")
