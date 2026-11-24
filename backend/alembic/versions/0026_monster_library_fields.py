"""monster library fields: external_id, image_url, tags, notes, origin

Revision ID: 0026
Revises: 0025
Create Date: 2026-11-23
"""

import uuid

import sqlalchemy as sa
from alembic import op

revision = "0026"
down_revision = "0025"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("monster_stat_blocks", sa.Column("external_id", sa.String(36), nullable=True))
    op.add_column("monster_stat_blocks", sa.Column("image_url", sa.String(1024), nullable=True))
    op.add_column(
        "monster_stat_blocks",
        sa.Column("tags", sa.JSON(), nullable=False, server_default=sa.text("(JSON_ARRAY())")),
    )
    op.add_column("monster_stat_blocks", sa.Column("notes", sa.Text(), nullable=True))
    op.add_column(
        "monster_stat_blocks",
        sa.Column("origin", sa.String(10), nullable=False, server_default="manual"),
    )

    bind = op.get_bind()
    monster_ids = [row[0] for row in bind.execute(sa.text("SELECT id FROM monster_stat_blocks")).fetchall()]
    for monster_id in monster_ids:
        bind.execute(
            sa.text("UPDATE monster_stat_blocks SET external_id = :eid WHERE id = :mid"),
            {"eid": str(uuid.uuid4()), "mid": monster_id},
        )

    op.alter_column("monster_stat_blocks", "external_id", existing_type=sa.String(36), nullable=False)
    op.create_unique_constraint("uq_monster_stat_block_external_id", "monster_stat_blocks", ["external_id"])
    op.create_check_constraint(
        "ck_monster_origin",
        "monster_stat_blocks",
        "origin IN ('manual', 'quickstart', 'legacy', 'fork')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_monster_origin", "monster_stat_blocks", type_="check")
    op.drop_constraint("uq_monster_stat_block_external_id", "monster_stat_blocks", type_="unique")
    op.drop_column("monster_stat_blocks", "origin")
    op.drop_column("monster_stat_blocks", "notes")
    op.drop_column("monster_stat_blocks", "tags")
    op.drop_column("monster_stat_blocks", "image_url")
    op.drop_column("monster_stat_blocks", "external_id")
