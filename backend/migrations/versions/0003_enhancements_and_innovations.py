"""enhancements and innovations

Revision ID: 0003_enhancements_and_innovations
Revises: 0002_multi_domain_platform
Create Date: 2026-12-09 05:00:00+00:00

"""
from alembic import op
import sqlalchemy as sa


revision = "0003_enhancements"
down_revision = "0002_multi_domain_platform"
branch_labels = None
depends_on = None


def upgrade():
    # 1. Users email verification columns (preserve existing users as verified)
    op.add_column("users", sa.Column("email_verified", sa.Boolean(), server_default="true", nullable=False))
    op.add_column("users", sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True))

    # 2. OTP and password reset tables
    op.create_table(
        "email_otps",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("otp_hash", sa.String(length=255), nullable=False),
        sa.Column("purpose", sa.String(length=40), server_default="email_verification", nullable=False),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("max_attempts", sa.Integer(), server_default="5", nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("attempts >= 0", name="ck_email_otps_attempts_non_neg"),
        sa.CheckConstraint("max_attempts > 0", name="ck_email_otps_max_attempts_pos"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_email_otps_user_id"), "email_otps", ["user_id"], unique=False)

    op.create_table(
        "password_reset_tokens",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("token_hash", sa.String(length=128), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_index(op.f("ix_password_reset_tokens_token_hash"), "password_reset_tokens", ["token_hash"], unique=True)
    op.create_index(op.f("ix_password_reset_tokens_user_id"), "password_reset_tokens", ["user_id"], unique=False)

    # 3. Extend resources, units, holds, bookings, reservations
    op.add_column("resources", sa.Column("requires_approval", sa.Boolean(), server_default="false", nullable=False))
    op.add_column("resources", sa.Column("price_per_unit", sa.Float(), server_default="0", nullable=False))
    op.add_column("resources", sa.Column("maintenance_reason", sa.String(length=255), nullable=True))

    op.add_column("resource_units", sa.Column("zone_label", sa.String(length=60), nullable=True))
    op.add_column("resource_units", sa.Column("is_covered", sa.Boolean(), server_default="false", nullable=False))
    op.add_column("resource_units", sa.Column("is_accessible", sa.Boolean(), server_default="false", nullable=False))

    op.add_column("holds", sa.Column("seat_labels", sa.JSON(), nullable=True))

    op.add_column("bookings", sa.Column("seat_labels", sa.JSON(), nullable=True))
    op.add_column("bookings", sa.Column("checkin_token", sa.String(length=64), nullable=True))
    op.add_column("bookings", sa.Column("checked_in_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("bookings", sa.Column("checked_in_by", sa.Uuid(as_uuid=True), nullable=True))
    op.create_unique_constraint("uq_bookings_checkin_token", "bookings", ["checkin_token"])

    op.add_column(
        "reservations",
        sa.Column("approval_status", sa.String(length=30), server_default="approved", nullable=False),
    )
    op.add_column("reservations", sa.Column("approval_reason", sa.String(length=255), nullable=True))
    op.add_column("reservations", sa.Column("approved_by", sa.Uuid(as_uuid=True), nullable=True))
    op.add_column("reservations", sa.Column("checkin_token", sa.String(length=64), nullable=True))
    op.add_column("reservations", sa.Column("checked_in_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("reservations", sa.Column("checked_in_by", sa.Uuid(as_uuid=True), nullable=True))
    op.add_column("reservations", sa.Column("rescheduled_count", sa.Integer(), server_default="0", nullable=False))
    op.add_column("reservations", sa.Column("maintenance_affected", sa.Boolean(), server_default="false", nullable=False))
    op.create_index(op.f("ix_reservations_approval_status"), "reservations", ["approval_status"], unique=False)
    op.create_unique_constraint("uq_reservations_checkin_token", "reservations", ["checkin_token"])

    # 4. Innovation tables
    op.create_table(
        "waitlist_entries",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("requested_quantity", sa.Integer(), server_default="1", nullable=False),
        sa.Column("slot_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("slot_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("priority_score", sa.Integer(), server_default="100", nullable=False),
        sa.Column("status", sa.String(length=20), server_default="waiting", nullable=False),
        sa.Column("offered_hold_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("requested_quantity > 0", name="ck_waitlist_qty_pos"),
        sa.CheckConstraint(
            "status IN ('waiting', 'offered', 'fulfilled', 'cancelled', 'expired')",
            name="ck_waitlist_status_valid",
        ),
        sa.ForeignKeyConstraint(["offered_hold_id"], ["resource_holds.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_waitlist_entries_resource_id"), "waitlist_entries", ["resource_id"], unique=False)
    op.create_index(op.f("ix_waitlist_entries_status"), "waitlist_entries", ["status"], unique=False)
    op.create_index(op.f("ix_waitlist_entries_user_id"), "waitlist_entries", ["user_id"], unique=False)

    op.create_table(
        "group_reservations",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("creator_user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("hold_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("reservation_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("group_name", sa.String(length=160), nullable=False),
        sa.Column("total_seats", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="forming", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('forming', 'confirmed', 'cancelled')", name="ck_group_res_status_valid"),
        sa.CheckConstraint("total_seats > 0", name="ck_group_res_total_seats_pos"),
        sa.ForeignKeyConstraint(["creator_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["hold_id"], ["resource_holds.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["reservation_id"], ["reservations.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("hold_id"),
        sa.UniqueConstraint("reservation_id"),
    )
    op.create_index(op.f("ix_group_reservations_creator_user_id"), "group_reservations", ["creator_user_id"], unique=False)
    op.create_index(op.f("ix_group_reservations_resource_id"), "group_reservations", ["resource_id"], unique=False)
    op.create_index(op.f("ix_group_reservations_status"), "group_reservations", ["status"], unique=False)

    op.create_table(
        "group_participants",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("group_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("status", sa.String(length=20), server_default="invited", nullable=False),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('invited', 'confirmed', 'declined')", name="ck_group_part_status_valid"),
        sa.ForeignKeyConstraint(["group_id"], ["group_reservations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("group_id", "email", name="uq_group_participants_group_email"),
    )
    op.create_index(op.f("ix_group_participants_group_id"), "group_participants", ["group_id"], unique=False)

    op.create_table(
        "notifications",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("event_type", sa.String(length=50), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("entity_type", sa.String(length=50), nullable=True),
        sa.Column("entity_id", sa.String(length=64), nullable=True),
        sa.Column("is_read", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_notifications_created_at"), "notifications", ["created_at"], unique=False)
    op.create_index(op.f("ix_notifications_event_type"), "notifications", ["event_type"], unique=False)
    op.create_index(op.f("ix_notifications_is_read"), "notifications", ["is_read"], unique=False)
    op.create_index(op.f("ix_notifications_user_id"), "notifications", ["user_id"], unique=False)

    op.create_table(
        "maintenance_windows",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("created_by_user_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("reason", sa.String(length=255), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="active", nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("status IN ('active', 'completed')", name="ck_maintenance_status_valid"),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_maintenance_windows_resource_id"), "maintenance_windows", ["resource_id"], unique=False)


def downgrade():
    op.drop_index(op.f("ix_maintenance_windows_resource_id"), table_name="maintenance_windows")
    op.drop_table("maintenance_windows")

    op.drop_index(op.f("ix_notifications_user_id"), table_name="notifications")
    op.drop_index(op.f("ix_notifications_is_read"), table_name="notifications")
    op.drop_index(op.f("ix_notifications_event_type"), table_name="notifications")
    op.drop_index(op.f("ix_notifications_created_at"), table_name="notifications")
    op.drop_table("notifications")

    op.drop_index(op.f("ix_group_participants_group_id"), table_name="group_participants")
    op.drop_table("group_participants")

    op.drop_index(op.f("ix_group_reservations_status"), table_name="group_reservations")
    op.drop_index(op.f("ix_group_reservations_resource_id"), table_name="group_reservations")
    op.drop_index(op.f("ix_group_reservations_creator_user_id"), table_name="group_reservations")
    op.drop_table("group_reservations")

    op.drop_index(op.f("ix_waitlist_entries_user_id"), table_name="waitlist_entries")
    op.drop_index(op.f("ix_waitlist_entries_status"), table_name="waitlist_entries")
    op.drop_index(op.f("ix_waitlist_entries_resource_id"), table_name="waitlist_entries")
    op.drop_table("waitlist_entries")

    op.drop_constraint("uq_reservations_checkin_token", "reservations", type_="unique")
    op.drop_index(op.f("ix_reservations_approval_status"), table_name="reservations")
    op.drop_column("reservations", "maintenance_affected")
    op.drop_column("reservations", "rescheduled_count")
    op.drop_column("reservations", "checked_in_by")
    op.drop_column("reservations", "checked_in_at")
    op.drop_column("reservations", "checkin_token")
    op.drop_column("reservations", "approved_by")
    op.drop_column("reservations", "approval_reason")
    op.drop_column("reservations", "approval_status")

    op.drop_constraint("uq_bookings_checkin_token", "bookings", type_="unique")
    op.drop_column("bookings", "checked_in_by")
    op.drop_column("bookings", "checked_in_at")
    op.drop_column("bookings", "checkin_token")
    op.drop_column("bookings", "seat_labels")

    op.drop_column("holds", "seat_labels")

    op.drop_column("resource_units", "is_accessible")
    op.drop_column("resource_units", "is_covered")
    op.drop_column("resource_units", "zone_label")

    op.drop_column("resources", "maintenance_reason")
    op.drop_column("resources", "price_per_unit")
    op.drop_column("resources", "requires_approval")

    op.drop_index(op.f("ix_password_reset_tokens_user_id"), table_name="password_reset_tokens")
    op.drop_index(op.f("ix_password_reset_tokens_token_hash"), table_name="password_reset_tokens")
    op.drop_table("password_reset_tokens")

    op.drop_index(op.f("ix_email_otps_user_id"), table_name="email_otps")
    op.drop_table("email_otps")

    op.drop_column("users", "email_verified_at")
    op.drop_column("users", "email_verified")
