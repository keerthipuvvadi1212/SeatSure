import uuid
from sqlalchemy import CheckConstraint, Index, UniqueConstraint
from app.extensions import db
from app.utils.time import get_effective_resource_status, to_iso_utc, utcnow


class DomainCategory(db.Model):
    __tablename__ = "domain_categories"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    slug = db.Column(db.String(64), nullable=False, unique=True, index=True)
    name = db.Column(db.String(120), nullable=False)
    description = db.Column(db.Text, nullable=False, default="")
    allocation_strategy = db.Column(db.String(32), nullable=False)
    default_hold_ttl_seconds = db.Column(db.Integer, nullable=False, default=120, server_default="120")
    is_active = db.Column(db.Boolean, nullable=False, default=True, server_default="true")
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    resources = db.relationship("Resource", back_populates="domain", lazy="dynamic")

    __table_args__ = (
        CheckConstraint(
            "allocation_strategy IN ('quantity', 'compute', 'unique_timeslot', 'hybrid_dock')",
            name="ck_domain_categories_strategy_valid",
        ),
        CheckConstraint("default_hold_ttl_seconds > 0", name="ck_domain_categories_ttl_positive"),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "slug": self.slug,
            "name": self.name,
            "description": self.description,
            "allocation_strategy": self.allocation_strategy,
            "default_hold_ttl_seconds": self.default_hold_ttl_seconds,
            "is_active": self.is_active,
            "created_at": to_iso_utc(self.created_at),
        }


class Resource(db.Model):
    __tablename__ = "resources"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    provider_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("providers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    domain_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("domain_categories.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, nullable=False)
    location = db.Column(db.String(255), nullable=False, index=True)
    allocation_strategy = db.Column(db.String(32), nullable=False)
    status = db.Column(db.String(20), nullable=False, default="active", server_default="active", index=True)
    requires_approval = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    price_per_unit = db.Column(db.Float, nullable=False, default=0.0, server_default="0")
    maintenance_reason = db.Column(db.String(255), nullable=True)
    legacy_event_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("events.id", ondelete="SET NULL"),
        nullable=True,
        unique=True,
    )
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    provider = db.relationship("Provider", back_populates="resources")
    domain = db.relationship("DomainCategory", back_populates="resources")
    availability = db.relationship(
        "ResourceAvailability", back_populates="resource", uselist=False, cascade="all, delete-orphan"
    )
    units = db.relationship("ResourceUnit", back_populates="resource", cascade="all, delete-orphan")
    time_slots = db.relationship("TimeSlot", back_populates="resource", cascade="all, delete-orphan")
    holds = db.relationship("ResourceHold", back_populates="resource", lazy="dynamic")
    reservations = db.relationship("Reservation", back_populates="resource", lazy="dynamic")

    event_detail = db.relationship("EventDetail", back_populates="resource", uselist=False, cascade="all, delete-orphan")
    compute_detail = db.relationship(
        "ComputeResourceDetail", back_populates="resource", uselist=False, cascade="all, delete-orphan"
    )
    ev_detail = db.relationship("EvChargingDetail", back_populates="resource", uselist=False, cascade="all, delete-orphan")
    lab_detail = db.relationship("LabEquipmentDetail", back_populates="resource", uselist=False, cascade="all, delete-orphan")
    parking_detail = db.relationship(
        "ParkingFacilityDetail", back_populates="resource", uselist=False, cascade="all, delete-orphan"
    )
    warehouse_detail = db.relationship(
        "WarehouseDockDetail", back_populates="resource", uselist=False, cascade="all, delete-orphan"
    )

    __table_args__ = (
        CheckConstraint(
            "allocation_strategy IN ('quantity', 'compute', 'unique_timeslot', 'hybrid_dock')",
            name="ck_resources_strategy_valid",
        ),
        CheckConstraint("status IN ('active', 'inactive', 'maintenance')", name="ck_resources_status_valid"),
        Index("ix_resources_domain_status", "domain_id", "status"),
    )

    def get_domain_details(self) -> dict:
        if self.event_detail:
            return self.event_detail.to_dict()
        if self.compute_detail:
            return self.compute_detail.to_dict()
        if self.ev_detail:
            return self.ev_detail.to_dict()
        if self.lab_detail:
            return self.lab_detail.to_dict()
        if self.parking_detail:
            return self.parking_detail.to_dict()
        if self.warehouse_detail:
            return self.warehouse_detail.to_dict()
        return {}

    def to_dict(self, include_units: bool = False) -> dict:
        effective_status = get_effective_resource_status(self)
        payload = {
            "id": str(self.id),
            "provider_id": str(self.provider_id),
            "provider_name": self.provider.organization_name if self.provider else None,
            "provider_status": self.provider.status if self.provider else None,
            "domain_id": str(self.domain_id),
            "domain_slug": self.domain.slug if self.domain else None,
            "domain_name": self.domain.name if self.domain else None,
            "default_hold_ttl_seconds": self.domain.default_hold_ttl_seconds if self.domain else 120,
            "title": self.title,
            "description": self.description,
            "location": self.location,
            "allocation_strategy": self.allocation_strategy,
            "status": effective_status,
            "raw_status": self.status,
            "requires_approval": self.requires_approval,
            "price_per_unit": self.price_per_unit,
            "maintenance_reason": self.maintenance_reason,
            "legacy_event_id": str(self.legacy_event_id) if self.legacy_event_id else None,
            "details": self.get_domain_details(),
            "availability": self.availability.to_dict() if self.availability else None,
            "unit_count": len(self.units) if self.units is not None else 0,
            "created_at": to_iso_utc(self.created_at),
        }
        if include_units:
            payload["units"] = [u.to_dict() for u in self.units]
        return payload


class ResourceAvailability(db.Model):
    __tablename__ = "resource_availability"

    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="CASCADE"),
        primary_key=True,
    )
    total_capacity = db.Column(db.Integer, nullable=False)
    remaining_capacity = db.Column(db.Integer, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    resource = db.relationship("Resource", back_populates="availability")

    __table_args__ = (
        CheckConstraint("total_capacity > 0", name="ck_res_avail_total_positive"),
        CheckConstraint("remaining_capacity >= 0", name="ck_res_avail_rem_non_neg"),
        CheckConstraint("remaining_capacity <= total_capacity", name="ck_res_avail_rem_lte_total"),
    )

    def to_dict(self) -> dict:
        return {
            "total_capacity": self.total_capacity,
            "remaining_capacity": self.remaining_capacity,
            "updated_at": to_iso_utc(self.updated_at),
        }


class ResourceUnit(db.Model):
    __tablename__ = "resource_units"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    unit_code = db.Column(db.String(64), nullable=False)
    label = db.Column(db.String(120), nullable=False)
    unit_type = db.Column(db.String(40), nullable=False)
    is_ev_compatible = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    power_kw = db.Column(db.Float, nullable=True)
    zone_label = db.Column(db.String(60), nullable=True)
    is_covered = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    is_accessible = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    status = db.Column(db.String(20), nullable=False, default="available", server_default="available", index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    resource = db.relationship("Resource", back_populates="units")

    __table_args__ = (
        UniqueConstraint("resource_id", "unit_code", name="uq_resource_units_resource_code"),
        CheckConstraint("status IN ('available', 'maintenance', 'inactive')", name="ck_resource_units_status"),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "resource_id": str(self.resource_id),
            "unit_code": self.unit_code,
            "label": self.label,
            "unit_type": self.unit_type,
            "is_ev_compatible": self.is_ev_compatible,
            "power_kw": self.power_kw,
            "zone_label": self.zone_label,
            "is_covered": self.is_covered,
            "is_accessible": self.is_accessible,
            "status": self.status,
            "created_at": to_iso_utc(self.created_at),
        }


class TimeSlot(db.Model):
    __tablename__ = "time_slots"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    unit_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resource_units.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    slot_start = db.Column(db.DateTime(timezone=True), nullable=False)
    slot_end = db.Column(db.DateTime(timezone=True), nullable=False)
    status = db.Column(db.String(20), nullable=False, default="open", server_default="open")
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    resource = db.relationship("Resource", back_populates="time_slots")

    __table_args__ = (
        CheckConstraint("slot_end > slot_start", name="ck_time_slots_window_valid"),
        CheckConstraint("status IN ('open', 'held', 'confirmed', 'blocked')", name="ck_time_slots_status_valid"),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "resource_id": str(self.resource_id),
            "unit_id": str(self.unit_id) if self.unit_id else None,
            "slot_start": to_iso_utc(self.slot_start),
            "slot_end": to_iso_utc(self.slot_end),
            "status": self.status,
        }
