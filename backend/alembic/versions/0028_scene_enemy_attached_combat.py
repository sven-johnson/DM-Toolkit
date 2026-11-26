"""scene_enemies: track which planned combat an enemy row was attached from

Revision ID: 0028
Revises: 0027
Create Date: 2026-11-26
"""

import sqlalchemy as sa
from alembic import op

revision = "0028"
down_revision = "0027"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "scene_enemies",
        sa.Column(
            "attached_saved_encounter_id", sa.String(36),
            sa.ForeignKey("saved_encounters.id", name="fk_scene_enemy_attached_encounter", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "scene_enemies",
        sa.Column("attached_encounter_updated_at", sa.DateTime(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("scene_enemies", "attached_encounter_updated_at")
    op.drop_column("scene_enemies", "attached_saved_encounter_id")
