"""dual role and active mode support

Revision ID: 0004_dual_role_active_mode
Revises: 0003_enhancements
Create Date: 2026-12-09 14:00:00+00:00

"""
from alembic import op
import sqlalchemy as sa


revision = "0004_dual_role_active_mode"
down_revision = "0003_enhancements"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "users",
        sa.Column("active_mode", sa.String(length=20), server_default="CONSUMER", nullable=False),
    )
    op.create_check_constraint(
        "ck_users_active_mode_valid",
        "users",
        "active_mode IN ('CONSUMER', 'PROVIDER', 'ADMIN')",
    )

    # Preserve existing single-role assignments strictly without granting both roles automatically.
    op.execute(
        """
        UPDATE users
        SET active_mode = CASE
            WHEN LOWER(role) IN ('provider', 'organizer') THEN 'PROVIDER'
            WHEN LOWER(role) = 'admin' THEN 'ADMIN'
            ELSE 'CONSUMER'
        END
        """
    )


def downgrade():
    op.drop_constraint("ck_users_active_mode_valid", "users", type_="check")
    op.drop_column("users", "active_mode")
