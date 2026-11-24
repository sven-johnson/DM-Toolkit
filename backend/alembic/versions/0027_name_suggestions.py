"""name_suggestions table, seeded from ability_flavors + new literal lists

Revision ID: 0027
Revises: 0026
Create Date: 2026-11-23
"""

import uuid

import sqlalchemy as sa
from alembic import op

from app.monster_factory.name_suggestion_seeds import (
    DAMAGE_SOURCE_EXTRA_SEEDS,
    MONSTER_NAME_SEEDS,
)

revision = "0027"
down_revision = "0026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "name_suggestions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("tags", sa.JSON(), nullable=True),
        sa.Column(
            "gm_profile_id", sa.String(36),
            sa.ForeignKey("gm_profiles.id", name="fk_name_suggestion_gm_profile", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("is_custom", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now()),
        sa.CheckConstraint("kind IN ('monster', 'damage_source')", name="ck_name_suggestion_kind"),
    )
    # A plain UNIQUE(kind, name, gm_profile_id) would not catch duplicate
    # global (NULL) entries under MySQL/SQLite NULL-distinct semantics, so
    # COALESCE the nullable FK to '' inside the index instead.
    op.execute(
        "CREATE UNIQUE INDEX uq_name_suggestion_kind_name_profile "
        "ON name_suggestions (kind, name, (COALESCE(gm_profile_id, '')))"
    )

    bind = op.get_bind()

    flavor_names = [row[0] for row in bind.execute(sa.text("SELECT DISTINCT name FROM ability_flavors")).fetchall()]
    insert_stmt = sa.text(
        "INSERT INTO name_suggestions (id, kind, name, is_custom) VALUES (:id, :kind, :name, FALSE)"
    )
    for name in flavor_names:
        bind.execute(insert_stmt, {"id": str(uuid.uuid4()), "kind": "damage_source", "name": name})
    for name in DAMAGE_SOURCE_EXTRA_SEEDS:
        bind.execute(insert_stmt, {"id": str(uuid.uuid4()), "kind": "damage_source", "name": name})
    for name in MONSTER_NAME_SEEDS:
        bind.execute(insert_stmt, {"id": str(uuid.uuid4()), "kind": "monster", "name": name})


def downgrade() -> None:
    op.drop_table("name_suggestions")
