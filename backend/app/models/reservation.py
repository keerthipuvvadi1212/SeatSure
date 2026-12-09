import uuid
from sqlalchemy import CheckConstraint, Index, UniqueConstraint
from app.extensions import db
from app.models.booking import generate_reference_code
from app.utils.time import to_iso_utc, utcnow


class ResourceHold(db.Model):
    __tablename__ = "resource_holds"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    unit_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resource_units.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    quantity = db.Column(db.Integer, nullable=False, default=1, server_default="1")
    slot_start = db.Column(db.DateTime(timezone=True), nullable=True)
    slot_end = db.Column(db.DateTime(timezone=True), nullable=True)
    metadata_json = db.Column(db.JSON, nullable=False, default=dict)
    status = db.Column(db.String(20), nullable=False, default="active", server_default="active", index=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user = db.relationship("User", back_populates="resource_holds")
    resource = db.relationship("Resource", back_populates="holds")
    unit = db.relationship("ResourceUnit")
    reservation = db.relationship("Reservation", back_populates="hold", uselist=False)
    allocation = db.relationship("ResourceAllocation", back_populates="hold", uselist=False)

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_resource_holds_qty_pos"),
        CheckConstraint(
            "status IN ('active', 'confirmed', 'cancelled', 'expired')",
            name="ck_resource_holds_status_valid",
        ),
        CheckConstraint(
            "(slot_start IS NULL AND slot_end IS NULL) OR (slot_start IS NOT NULL AND slot_end IS NOT NULL AND slot_end > slot_start)",
            name="ck_resource_holds_slot_valid",
        ),
        Index("ix_resource_holds_res_status_expires", "resource_id", "status", "expires_at"),
        Index("ix_resource_holds_unit_window", "unit_id", "status", "slot_start", "slot_end"),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "user_id": str(self.user_id),
            "resource_id": str(self.resource_id),
            "resource_title": self.resource.title if self.resource else None,
            "resource_location": self.resource.location if self.resource else None,
            "domain_slug": self.resource.domain.slug if self.resource and self.resource.domain else None,
            "domain_name": self.resource.domain.name if self.resource and self.resource.domain else None,
            "allocation_strategy": self.resource.allocation_strategy if self.resource else None,
            "unit_id": str(self.unit_id) if self.unit_id else None,
            "unit_code": self.unit.unit_code if self.unit else None,
            "quantity": self.quantity,
            "slot_start": to_iso_utc(self.slot_start),
            "slot_end": to_iso_utc(self.slot_end),
            "metadata": self.metadata_json or {},
            "status": self.status,
            "expires_at": to_iso_utc(self.expires_at),
            "created_at": to_iso_utc(self.created_at),
            "reservation_id": str(self.reservation.id) if self.reservation else None,
        }


class Reservation(db.Model):
    __tablename__ = "reservations"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    reference_code = db.Column(db.String(20), nullable=False, unique=True, default=generate_reference_code)
    user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    unit_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resource_units.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    hold_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resource_holds.id", ondelete="RESTRICT"),
        nullable=False,
    )
    quantity = db.Column(db.Integer, nullable=False, default=1, server_default="1")
    slot_start = db.Column(db.DateTime(timezone=True), nullable=True)
    slot_end = db.Column(db.DateTime(timezone=True), nullable=True)
    metadata_json = db.Column(db.JSON, nullable=False, default=dict)
    idempotency_key = db.Column(db.String(128), nullable=False)
    status = db.Column(db.String(20), nullable=False, default="confirmed", server_default="confirmed", index=True)
    approval_status = db.Column(db.String(30), nullable=False, default="approved", server_default="approved", index=True)
    approval_reason = db.Column(db.String(255), nullable=True)
    approved_by = db.Column(db.Uuid(as_uuid=True), nullable=True)
    checkin_token = db.Column(db.String(64), nullable=True, unique=True)
    checked_in_at = db.Column(db.DateTime(timezone=True), nullable=True)
    checked_in_by = db.Column(db.Uuid(as_uuid=True), nullable=True)
    rescheduled_count = db.Column(db.Integer, nullable=False, default=0, server_default="0")
    maintenance_affected = db.Column(db.Boolean, nullable=False, default=False, server_default="false")
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user = db.relationship("User", back_populates="reservations")
    resource = db.relationship("Resource", back_populates="reservations")
    unit = db.relationship("ResourceUnit")
    hold = db.relationship("ResourceHold", back_populates="reservation")

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_reservations_qty_pos"),
        CheckConstraint("status IN ('confirmed', 'cancelled')", name="ck_reservations_status_valid"),
        UniqueConstraint("hold_id", name="uq_reservations_hold_id"),
        UniqueConstraint("user_id", "idempotency_key", name="uq_reservations_user_idempotency_key"),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "reference_code": self.reference_code,
            "user_id": str(self.user_id),
            "user_name": self.user.full_name if self.user else None,
            "user_email": self.user.email if self.user else None,
            "resource_id": str(self.resource_id),
            "resource_title": self.resource.title if self.resource else None,
            "resource_location": self.resource.location if self.resource else None,
            "domain_slug": self.resource.domain.slug if self.resource and self.resource.domain else None,
            "domain_name": self.resource.domain.name if self.resource and self.resource.domain else None,
            "allocation_strategy": self.resource.allocation_strategy if self.resource else None,
            "unit_id": str(self.unit_id) if self.unit_id else None,
            "unit_code": self.unit.unit_code if self.unit else None,
            "hold_id": str(self.hold_id),
            "quantity": self.quantity,
            "price_per_unit": float(self.resource.price_per_unit) if self.resource and self.resource.price_per_unit is not None else 0.0,
            "total_price": round(float(self.resource.price_per_unit or 0.0) * self.quantity, 2) if self.resource else 0.0,
            "slot_start": to_iso_utc(self.slot_start),
            "slot_end": to_iso_utc(self.slot_end),
            "metadata": self.metadata_json or {},
            "idempotency_key": self.idempotency_key,
            "status": self.status,
            "approval_status": self.approval_status,
            "approval_reason": self.approval_reason,
            "checkin_token": self.checkin_token,
            "checked_in_at": to_iso_utc(self.checked_in_at),
            "rescheduled_count": self.rescheduled_count,
            "maintenance_affected": self.maintenance_affected,
            "created_at": to_iso_utc(self.created_at),
        }


class IdempotencyRecord(db.Model):
    __tablename__ = "idempotency_records"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    operation = db.Column(db.String(64), nullable=False)
    idempotency_key = db.Column(db.String(128), nullable=False)
    target_id = db.Column(db.Uuid(as_uuid=True), nullable=False)
    status_code = db.Column(db.Integer, nullable=False, default=200)
    response_payload = db.Column(db.JSON, nullable=False, default=dict)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    __table_args__ = (
        UniqueConstraint("user_id", "operation", "idempotency_key", name="uq_idempotency_user_op_key"),
    )


class ResourceAllocation(db.Model):
    __tablename__ = "resource_allocations"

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
    hold_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resource_holds.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    reservation_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("reservations.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    allocation_type = db.Column(db.String(32), nullable=False)
    quantity = db.Column(db.Integer, nullable=False, default=1)
    slot_start = db.Column(db.DateTime(timezone=True), nullable=True)
    slot_end = db.Column(db.DateTime(timezone=True), nullable=True)
    compute_spec = db.Column(db.JSON, nullable=True)
    status = db.Column(db.String(20), nullable=False, default="active_hold", server_default="active_hold", index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    hold = db.relationship("ResourceHold", back_populates="allocation")

    __table_args__ = (
        CheckConstraint(
            "allocation_type IN ('quantity', 'compute', 'unique_timeslot', 'timeslot', 'hybrid_dock')",
            name="ck_res_alloc_type_valid",
        ),
        CheckConstraint(
            "status IN ('active_hold', 'confirmed', 'released')",
            name="ck_res_alloc_status_valid",
        ),
        Index("ix_res_alloc_unit_status_window", "unit_id", "status", "slot_start", "slot_end"),
    )


class AuditLog(db.Model):
    __tablename__ = "audit_logs"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    actor_user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    action = db.Column(db.String(80), nullable=False, index=True)
    entity_type = db.Column(db.String(50), nullable=False)
    entity_id = db.Column(db.String(64), nullable=False)
    details_json = db.Column(db.JSON, nullable=False, default=dict)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow, index=True)

    actor = db.relationship("User")

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "actor_user_id": str(self.actor_user_id) if self.actor_user_id else None,
            "actor_email": self.actor.email if self.actor else None,
            "action": self.action,
            "entity_type": self.entity_type,
            "entity_id": self.entity_id,
            "details": self.details_json or {},
            "created_at": to_iso_utc(self.created_at),
        }
