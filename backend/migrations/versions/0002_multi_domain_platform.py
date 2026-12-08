"""multi domain platform

Revision ID: 0002_multi_domain_platform
Revises: 0001_initial_schema
Create Date: 2026-12-08 14:00:00+00:00

"""
from alembic import op
import sqlalchemy as sa


revision = "0002_multi_domain_platform"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None


def upgrade():
    # 1. Extend users table safely
    op.add_column("users", sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False))
    op.drop_constraint("ck_users_role_valid", "users", type_="check")
    op.create_check_constraint(
        "ck_users_role_valid",
        "users",
        "role IN ('user', 'organizer', 'consumer', 'provider', 'admin')",
    )

    # 2. Roles and user_roles
    op.create_table(
        "roles",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=32), nullable=False),
        sa.Column("description", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("name"),
    )
    op.create_index(op.f("ix_roles_name"), "roles", ["name"], unique=True)

    op.create_table(
        "user_roles",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("role_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["role_id"], ["roles.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "role_id", name="uq_user_roles_user_role"),
    )
    op.create_index(op.f("ix_user_roles_role_id"), "user_roles", ["role_id"], unique=False)
    op.create_index(op.f("ix_user_roles_user_id"), "user_roles", ["user_id"], unique=False)

    # 3. Providers
    op.create_table(
        "providers",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("organization_name", sa.String(length=160), nullable=False),
        sa.Column("provider_type", sa.String(length=60), server_default="general", nullable=False),
        sa.Column("status", sa.String(length=20), server_default="approved", nullable=False),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('pending', 'approved', 'suspended')", name="ck_providers_status_valid"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id"),
    )
    op.create_index(op.f("ix_providers_status"), "providers", ["status"], unique=False)
    op.create_index(op.f("ix_providers_user_id"), "providers", ["user_id"], unique=True)

    # 4. Domain categories
    op.create_table(
        "domain_categories",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("slug", sa.String(length=64), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("allocation_strategy", sa.String(length=32), nullable=False),
        sa.Column("default_hold_ttl_seconds", sa.Integer(), server_default="120", nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "allocation_strategy IN ('quantity', 'compute', 'unique_timeslot', 'hybrid_dock')",
            name="ck_domain_categories_strategy_valid",
        ),
        sa.CheckConstraint("default_hold_ttl_seconds > 0", name="ck_domain_categories_ttl_positive"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )
    op.create_index(op.f("ix_domain_categories_slug"), "domain_categories", ["slug"], unique=True)

    # 5. Resources
    op.create_table(
        "resources",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("provider_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("domain_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("location", sa.String(length=255), nullable=False),
        sa.Column("allocation_strategy", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="active", nullable=False),
        sa.Column("legacy_event_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "allocation_strategy IN ('quantity', 'compute', 'unique_timeslot', 'hybrid_dock')",
            name="ck_resources_strategy_valid",
        ),
        sa.CheckConstraint("status IN ('active', 'inactive', 'maintenance')", name="ck_resources_status_valid"),
        sa.ForeignKeyConstraint(["domain_id"], ["domain_categories.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["legacy_event_id"], ["events.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["provider_id"], ["providers.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("legacy_event_id"),
    )
    op.create_index("ix_resources_domain_status", "resources", ["domain_id", "status"], unique=False)
    op.create_index(op.f("ix_resources_domain_id"), "resources", ["domain_id"], unique=False)
    op.create_index(op.f("ix_resources_location"), "resources", ["location"], unique=False)
    op.create_index(op.f("ix_resources_provider_id"), "resources", ["provider_id"], unique=False)
    op.create_index(op.f("ix_resources_status"), "resources", ["status"], unique=False)

    # 6. Availability, units, time slots
    op.create_table(
        "resource_availability",
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("total_capacity", sa.Integer(), nullable=False),
        sa.Column("remaining_capacity", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("remaining_capacity <= total_capacity", name="ck_res_avail_rem_lte_total"),
        sa.CheckConstraint("remaining_capacity >= 0", name="ck_res_avail_rem_non_neg"),
        sa.CheckConstraint("total_capacity > 0", name="ck_res_avail_total_positive"),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("resource_id"),
    )

    op.create_table(
        "resource_units",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("unit_code", sa.String(length=64), nullable=False),
        sa.Column("label", sa.String(length=120), nullable=False),
        sa.Column("unit_type", sa.String(length=40), nullable=False),
        sa.Column("is_ev_compatible", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("power_kw", sa.Float(), nullable=True),
        sa.Column("status", sa.String(length=20), server_default="available", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('available', 'maintenance', 'inactive')", name="ck_resource_units_status"),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("resource_id", "unit_code", name="uq_resource_units_resource_code"),
    )
    op.create_index(op.f("ix_resource_units_resource_id"), "resource_units", ["resource_id"], unique=False)
    op.create_index(op.f("ix_resource_units_status"), "resource_units", ["status"], unique=False)

    op.create_table(
        "time_slots",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("unit_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("slot_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("slot_end", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="open", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("slot_end > slot_start", name="ck_time_slots_window_valid"),
        sa.CheckConstraint("status IN ('open', 'held', 'confirmed', 'blocked')", name="ck_time_slots_status_valid"),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["unit_id"], ["resource_units.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_time_slots_resource_id"), "time_slots", ["resource_id"], unique=False)
    op.create_index(op.f("ix_time_slots_unit_id"), "time_slots", ["unit_id"], unique=False)

    # 7. Six domain detail tables
    op.create_table(
        "event_details",
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("event_type", sa.String(length=40), server_default="conference", nullable=False),
        sa.Column("ticket_category", sa.String(length=60), server_default="General", nullable=False),
        sa.Column("event_date", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("resource_id"),
    )

    op.create_table(
        "compute_resource_details",
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("gpu_model", sa.String(length=100), nullable=False),
        sa.Column("total_gpu_count", sa.Integer(), nullable=False),
        sa.Column("remaining_gpu_count", sa.Integer(), nullable=False),
        sa.Column("vram_per_gpu_gb", sa.Integer(), nullable=False),
        sa.Column("total_vram_gb", sa.Integer(), nullable=False),
        sa.Column("remaining_vram_gb", sa.Integer(), nullable=False),
        sa.Column("total_cpu_cores", sa.Integer(), nullable=False),
        sa.Column("remaining_cpu_cores", sa.Integer(), nullable=False),
        sa.Column("total_ram_gb", sa.Integer(), nullable=False),
        sa.Column("remaining_ram_gb", sa.Integer(), nullable=False),
        sa.Column("total_storage_gb", sa.Integer(), nullable=False),
        sa.Column("remaining_storage_gb", sa.Integer(), nullable=False),
        sa.Column("max_compute_duration_hours", sa.Integer(), server_default="24", nullable=False),
        sa.Column("allowed_priorities", sa.String(length=120), server_default="low,normal,high,urgent", nullable=False),
        sa.CheckConstraint("max_compute_duration_hours > 0", name="ck_compute_max_hours_pos"),
        sa.CheckConstraint("remaining_cpu_cores >= 0 AND remaining_cpu_cores <= total_cpu_cores", name="ck_compute_rem_cpu"),
        sa.CheckConstraint("remaining_gpu_count >= 0 AND remaining_gpu_count <= total_gpu_count", name="ck_compute_rem_gpu"),
        sa.CheckConstraint("remaining_ram_gb >= 0 AND remaining_ram_gb <= total_ram_gb", name="ck_compute_rem_ram"),
        sa.CheckConstraint("remaining_storage_gb >= 0 AND remaining_storage_gb <= total_storage_gb", name="ck_compute_rem_storage"),
        sa.CheckConstraint("remaining_vram_gb >= 0 AND remaining_vram_gb <= total_vram_gb", name="ck_compute_rem_vram"),
        sa.CheckConstraint("total_cpu_cores > 0", name="ck_compute_total_cpu_pos"),
        sa.CheckConstraint("total_gpu_count > 0", name="ck_compute_total_gpu_pos"),
        sa.CheckConstraint("total_ram_gb > 0", name="ck_compute_total_ram_pos"),
        sa.CheckConstraint("total_storage_gb > 0", name="ck_compute_total_storage_pos"),
        sa.CheckConstraint("total_vram_gb > 0", name="ck_compute_total_vram_pos"),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("resource_id"),
    )

    op.create_table(
        "ev_charging_details",
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("station_name", sa.String(length=160), nullable=False),
        sa.Column("connector_type", sa.String(length=40), nullable=False),
        sa.Column("power_capacity_kw", sa.Float(), nullable=False),
        sa.Column("default_duration_minutes", sa.Integer(), server_default="60", nullable=False),
        sa.CheckConstraint("default_duration_minutes > 0", name="ck_ev_duration_positive"),
        sa.CheckConstraint("power_capacity_kw > 0", name="ck_ev_power_positive"),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("resource_id"),
    )

    op.create_table(
        "lab_equipment_details",
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("laboratory_name", sa.String(length=160), nullable=False),
        sa.Column("equipment_category", sa.String(length=80), nullable=False),
        sa.Column("supervisor_name", sa.String(length=120), nullable=False),
        sa.Column("max_usage_minutes", sa.Integer(), server_default="180", nullable=False),
        sa.CheckConstraint("max_usage_minutes > 0", name="ck_lab_max_usage_positive"),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("resource_id"),
    )

    op.create_table(
        "parking_facility_details",
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("facility_name", sa.String(length=160), nullable=False),
        sa.Column("parking_zone", sa.String(length=60), nullable=False),
        sa.Column("vehicle_type", sa.String(length=40), server_default="car", nullable=False),
        sa.Column("is_ev_compatible", sa.Boolean(), server_default="false", nullable=False),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("resource_id"),
    )

    op.create_table(
        "warehouse_dock_details",
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("warehouse_name", sa.String(length=160), nullable=False),
        sa.Column("supported_cargo_types", sa.String(length=255), nullable=False),
        sa.Column("dock_capacity", sa.Integer(), nullable=False),
        sa.Column("default_loading_minutes", sa.Integer(), server_default="45", nullable=False),
        sa.Column("default_unloading_minutes", sa.Integer(), server_default="45", nullable=False),
        sa.CheckConstraint("dock_capacity > 0", name="ck_warehouse_dock_capacity_pos"),
        sa.CheckConstraint("default_loading_minutes > 0", name="ck_warehouse_load_min_pos"),
        sa.CheckConstraint("default_unloading_minutes > 0", name="ck_warehouse_unload_min_pos"),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("resource_id"),
    )

    # 8. Shared reservation engine tables
    op.create_table(
        "resource_holds",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("unit_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("quantity", sa.Integer(), server_default="1", nullable=False),
        sa.Column("slot_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("slot_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("metadata_json", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="active", nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("quantity > 0", name="ck_resource_holds_qty_pos"),
        sa.CheckConstraint(
            "status IN ('active', 'confirmed', 'cancelled', 'expired')",
            name="ck_resource_holds_status_valid",
        ),
        sa.CheckConstraint(
            "(slot_start IS NULL AND slot_end IS NULL) OR (slot_start IS NOT NULL AND slot_end IS NOT NULL AND slot_end > slot_start)",
            name="ck_resource_holds_slot_valid",
        ),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["unit_id"], ["resource_units.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_resource_holds_res_status_expires", "resource_holds", ["resource_id", "status", "expires_at"], unique=False)
    op.create_index("ix_resource_holds_unit_window", "resource_holds", ["unit_id", "status", "slot_start", "slot_end"], unique=False)
    op.create_index(op.f("ix_resource_holds_resource_id"), "resource_holds", ["resource_id"], unique=False)
    op.create_index(op.f("ix_resource_holds_status"), "resource_holds", ["status"], unique=False)
    op.create_index(op.f("ix_resource_holds_unit_id"), "resource_holds", ["unit_id"], unique=False)
    op.create_index(op.f("ix_resource_holds_user_id"), "resource_holds", ["user_id"], unique=False)

    op.create_table(
        "reservations",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("reference_code", sa.String(length=20), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("unit_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("hold_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("quantity", sa.Integer(), server_default="1", nullable=False),
        sa.Column("slot_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("slot_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("metadata_json", sa.JSON(), nullable=False),
        sa.Column("idempotency_key", sa.String(length=128), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="confirmed", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("quantity > 0", name="ck_reservations_qty_pos"),
        sa.CheckConstraint("status IN ('confirmed', 'cancelled')", name="ck_reservations_status_valid"),
        sa.ForeignKeyConstraint(["hold_id"], ["resource_holds.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["unit_id"], ["resource_units.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("hold_id", name="uq_reservations_hold_id"),
        sa.UniqueConstraint("reference_code"),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_reservations_user_idempotency_key"),
    )
    op.create_index(op.f("ix_reservations_resource_id"), "reservations", ["resource_id"], unique=False)
    op.create_index(op.f("ix_reservations_status"), "reservations", ["status"], unique=False)
    op.create_index(op.f("ix_reservations_unit_id"), "reservations", ["unit_id"], unique=False)
    op.create_index(op.f("ix_reservations_user_id"), "reservations", ["user_id"], unique=False)

    op.create_table(
        "idempotency_records",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("operation", sa.String(length=64), nullable=False),
        sa.Column("idempotency_key", sa.String(length=128), nullable=False),
        sa.Column("target_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("status_code", sa.Integer(), nullable=False),
        sa.Column("response_payload", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "operation", "idempotency_key", name="uq_idempotency_user_op_key"),
    )
    op.create_index(op.f("ix_idempotency_records_user_id"), "idempotency_records", ["user_id"], unique=False)

    op.create_table(
        "resource_allocations",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("resource_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("unit_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("hold_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("reservation_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("allocation_type", sa.String(length=32), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("slot_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("slot_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("compute_spec", sa.JSON(), nullable=True),
        sa.Column("status", sa.String(length=20), server_default="active_hold", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "allocation_type IN ('quantity', 'compute', 'unique_timeslot', 'timeslot', 'hybrid_dock')",
            name="ck_res_alloc_type_valid",
        ),
        sa.CheckConstraint("status IN ('active_hold', 'confirmed', 'released')", name="ck_res_alloc_status_valid"),
        sa.ForeignKeyConstraint(["hold_id"], ["resource_holds.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["reservation_id"], ["reservations.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["resource_id"], ["resources.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["unit_id"], ["resource_units.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("hold_id"),
    )
    op.create_index("ix_res_alloc_unit_status_window", "resource_allocations", ["unit_id", "status", "slot_start", "slot_end"], unique=False)
    op.create_index(op.f("ix_resource_allocations_reservation_id"), "resource_allocations", ["reservation_id"], unique=False)
    op.create_index(op.f("ix_resource_allocations_resource_id"), "resource_allocations", ["resource_id"], unique=False)
    op.create_index(op.f("ix_resource_allocations_status"), "resource_allocations", ["status"], unique=False)
    op.create_index(op.f("ix_resource_allocations_unit_id"), "resource_allocations", ["unit_id"], unique=False)

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("actor_user_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("action", sa.String(length=80), nullable=False),
        sa.Column("entity_type", sa.String(length=50), nullable=False),
        sa.Column("entity_id", sa.String(length=64), nullable=False),
        sa.Column("details_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["actor_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_audit_logs_action"), "audit_logs", ["action"], unique=False)
    op.create_index(op.f("ix_audit_logs_actor_user_id"), "audit_logs", ["actor_user_id"], unique=False)
    op.create_index(op.f("ix_audit_logs_created_at"), "audit_logs", ["created_at"], unique=False)

    # 9. Seed canonical roles & 6 domains + backfill existing users & events safely
    op.execute(
        """
        INSERT INTO roles (id, name, description, created_at) VALUES
          ('10000000-0000-0000-0000-000000000001', 'consumer', 'Reserve resources across SeatSure domains', NOW()),
          ('10000000-0000-0000-0000-000000000002', 'provider', 'Publish and manage reservable resources', NOW()),
          ('10000000-0000-0000-0000-000000000003', 'admin', 'Platform administrator', NOW())
        ON CONFLICT (name) DO NOTHING;

        INSERT INTO domain_categories (id, slug, name, description, allocation_strategy, default_hold_ttl_seconds, is_active, created_at) VALUES
          ('20000000-0000-0000-0000-000000000001', 'event_booking', 'Event Booking', 'Conferences, workshops, college fests, hackathons, seminars, and concerts.', 'quantity', 120, true, NOW()),
          ('20000000-0000-0000-0000-000000000002', 'ai_gpu_compute', 'AI & GPU Compute', 'GPU nodes, VRAM, CPU, RAM, and storage reservations for AI training and compute.', 'compute', 120, true, NOW()),
          ('20000000-0000-0000-0000-000000000003', 'ev_charging', 'EV Charging', 'Fast-charging EV station ports with connector types and timed booking windows.', 'unique_timeslot', 120, true, NOW()),
          ('20000000-0000-0000-0000-000000000004', 'lab_equipment', 'Research & Lab Equipment', 'Shared scientific and engineering laboratory instruments with supervised time slots.', 'unique_timeslot', 120, true, NOW()),
          ('20000000-0000-0000-0000-000000000005', 'smart_parking', 'Smart Parking', 'Zone-based parking slots with vehicle type and EV-compatibility scheduling.', 'unique_timeslot', 120, true, NOW()),
          ('20000000-0000-0000-0000-000000000006', 'warehouse_logistics', 'Warehouse & Logistics', 'Loading and unloading dock scheduling with cargo types and dock capacity.', 'hybrid_dock', 120, true, NOW())
        ON CONFLICT (slug) DO NOTHING;
        """
    )

    op.execute(
        """
        INSERT INTO user_roles (id, user_id, role_id, created_at)
        SELECT gen_random_uuid(), u.id, r.id, NOW()
        FROM users u
        JOIN roles r ON r.name = CASE
            WHEN u.role IN ('organizer', 'provider') THEN 'provider'
            WHEN u.role = 'admin' THEN 'admin'
            ELSE 'consumer'
        END
        ON CONFLICT (user_id, role_id) DO NOTHING;

        INSERT INTO providers (id, user_id, organization_name, provider_type, status, verified_at, created_at)
        SELECT gen_random_uuid(), u.id, u.full_name, 'event_organizer', 'approved', NOW(), NOW()
        FROM users u
        WHERE u.role IN ('organizer', 'provider')
        ON CONFLICT (user_id) DO NOTHING;

        INSERT INTO resources (id, provider_id, domain_id, title, description, location, allocation_strategy, status, legacy_event_id, created_at)
        SELECT e.id, p.id, '20000000-0000-0000-0000-000000000001', e.name, e.description, e.location, 'quantity', 'active', e.id, e.created_at
        FROM events e
        JOIN providers p ON p.user_id = e.organizer_id
        ON CONFLICT (legacy_event_id) DO NOTHING;

        INSERT INTO event_details (resource_id, event_type, ticket_category, event_date)
        SELECT r.id, 'conference', 'General', e.event_date
        FROM events e
        JOIN resources r ON r.legacy_event_id = e.id
        ON CONFLICT (resource_id) DO NOTHING;

        INSERT INTO resource_availability (resource_id, total_capacity, remaining_capacity, updated_at)
        SELECT r.id, e.capacity, e.remaining_seats, NOW()
        FROM events e
        JOIN resources r ON r.legacy_event_id = e.id
        ON CONFLICT (resource_id) DO NOTHING;
        """
    )


def downgrade():
    op.drop_index(op.f("ix_audit_logs_created_at"), table_name="audit_logs")
    op.drop_index(op.f("ix_audit_logs_actor_user_id"), table_name="audit_logs")
    op.drop_index(op.f("ix_audit_logs_action"), table_name="audit_logs")
    op.drop_table("audit_logs")

    op.drop_index(op.f("ix_resource_allocations_unit_id"), table_name="resource_allocations")
    op.drop_index(op.f("ix_resource_allocations_status"), table_name="resource_allocations")
    op.drop_index(op.f("ix_resource_allocations_resource_id"), table_name="resource_allocations")
    op.drop_index(op.f("ix_resource_allocations_reservation_id"), table_name="resource_allocations")
    op.drop_index("ix_res_alloc_unit_status_window", table_name="resource_allocations")
    op.drop_table("resource_allocations")

    op.drop_index(op.f("ix_idempotency_records_user_id"), table_name="idempotency_records")
    op.drop_table("idempotency_records")

    op.drop_index(op.f("ix_reservations_user_id"), table_name="reservations")
    op.drop_index(op.f("ix_reservations_unit_id"), table_name="reservations")
    op.drop_index(op.f("ix_reservations_status"), table_name="reservations")
    op.drop_index(op.f("ix_reservations_resource_id"), table_name="reservations")
    op.drop_table("reservations")

    op.drop_index(op.f("ix_resource_holds_user_id"), table_name="resource_holds")
    op.drop_index(op.f("ix_resource_holds_unit_id"), table_name="resource_holds")
    op.drop_index(op.f("ix_resource_holds_status"), table_name="resource_holds")
    op.drop_index(op.f("ix_resource_holds_resource_id"), table_name="resource_holds")
    op.drop_index("ix_resource_holds_unit_window", table_name="resource_holds")
    op.drop_index("ix_resource_holds_res_status_expires", table_name="resource_holds")
    op.drop_table("resource_holds")

    op.drop_table("warehouse_dock_details")
    op.drop_table("parking_facility_details")
    op.drop_table("lab_equipment_details")
    op.drop_table("ev_charging_details")
    op.drop_table("compute_resource_details")
    op.drop_table("event_details")

    op.drop_index(op.f("ix_time_slots_unit_id"), table_name="time_slots")
    op.drop_index(op.f("ix_time_slots_resource_id"), table_name="time_slots")
    op.drop_table("time_slots")

    op.drop_index(op.f("ix_resource_units_status"), table_name="resource_units")
    op.drop_index(op.f("ix_resource_units_resource_id"), table_name="resource_units")
    op.drop_table("resource_units")

    op.drop_table("resource_availability")

    op.drop_index(op.f("ix_resources_status"), table_name="resources")
    op.drop_index(op.f("ix_resources_provider_id"), table_name="resources")
    op.drop_index(op.f("ix_resources_location"), table_name="resources")
    op.drop_index(op.f("ix_resources_domain_id"), table_name="resources")
    op.drop_index("ix_resources_domain_status", table_name="resources")
    op.drop_table("resources")

    op.drop_index(op.f("ix_domain_categories_slug"), table_name="domain_categories")
    op.drop_table("domain_categories")

    op.drop_index(op.f("ix_providers_user_id"), table_name="providers")
    op.drop_index(op.f("ix_providers_status"), table_name="providers")
    op.drop_table("providers")

    op.drop_index(op.f("ix_user_roles_user_id"), table_name="user_roles")
    op.drop_index(op.f("ix_user_roles_role_id"), table_name="user_roles")
    op.drop_table("user_roles")

    op.drop_index(op.f("ix_roles_name"), table_name="roles")
    op.drop_table("roles")

    op.drop_constraint("ck_users_role_valid", "users", type_="check")
    op.create_check_constraint("ck_users_role_valid", "users", "role IN ('user', 'organizer')")
    op.drop_column("users", "is_active")
