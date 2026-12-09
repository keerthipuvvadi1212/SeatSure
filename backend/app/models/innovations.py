import uuid
from sqlalchemy import CheckConstraint, UniqueConstraint
from app.extensions import db
from app.utils.time import to_iso_utc, utcnow


class WaitlistEntry(db.Model):
    __tablename__ = "waitlist_entries"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    requested_quantity = db.Column(db.Integer, nullable=False, default=1, server_default="1")
    slot_start = db.Column(db.DateTime(timezone=True), nullable=True)
    slot_end = db.Column(db.DateTime(timezone=True), nullable=True)
    priority_score = db.Column(db.Integer, nullable=False, default=100, server_default="100")
    status = db.Column(db.String(20), nullable=False, default="waiting", server_default="waiting", index=True)
    offered_hold_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resource_holds.id", ondelete="SET NULL"),
        nullable=True,
    )
    expires_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user = db.relationship("User")
    resource = db.relationship("Resource")

    __table_args__ = (
        CheckConstraint("requested_quantity > 0", name="ck_waitlist_qty_pos"),
        CheckConstraint(
            "status IN ('waiting', 'offered', 'fulfilled', 'cancelled', 'expired')",
            name="ck_waitlist_status_valid",
        ),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "user_id": str(self.user_id),
            "user_name": self.user.full_name if self.user else None,
            "resource_id": str(self.resource_id),
            "resource_title": self.resource.title if self.resource else None,
            "domain_slug": self.resource.domain.slug if self.resource and self.resource.domain else None,
            "requested_quantity": self.requested_quantity,
            "slot_start": to_iso_utc(self.slot_start),
            "slot_end": to_iso_utc(self.slot_end),
            "priority_score": self.priority_score,
            "status": self.status,
            "offered_hold_id": str(self.offered_hold_id) if self.offered_hold_id else None,
            "expires_at": to_iso_utc(self.expires_at),
            "created_at": to_iso_utc(self.created_at),
        }


class GroupReservation(db.Model):
    __tablename__ = "group_reservations"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    creator_user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    hold_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resource_holds.id", ondelete="SET NULL"),
        nullable=True,
        unique=True,
    )
    reservation_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("reservations.id", ondelete="SET NULL"),
        nullable=True,
        unique=True,
    )
    group_name = db.Column(db.String(160), nullable=False)
    total_seats = db.Column(db.Integer, nullable=False)
    status = db.Column(db.String(20), nullable=False, default="forming", server_default="forming", index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    creator = db.relationship("User")
    resource = db.relationship("Resource")
    participants = db.relationship(
        "GroupParticipant", back_populates="group", cascade="all, delete-orphan"
    )

    __table_args__ = (
        CheckConstraint("total_seats > 0", name="ck_group_res_total_seats_pos"),
        CheckConstraint("status IN ('forming', 'confirmed', 'cancelled')", name="ck_group_res_status_valid"),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "creator_user_id": str(self.creator_user_id),
            "creator_name": self.creator.full_name if self.creator else None,
            "resource_id": str(self.resource_id),
            "resource_title": self.resource.title if self.resource else None,
            "hold_id": str(self.hold_id) if self.hold_id else None,
            "reservation_id": str(self.reservation_id) if self.reservation_id else None,
            "group_name": self.group_name,
            "total_seats": self.total_seats,
            "status": self.status,
            "participants": [p.to_dict() for p in self.participants],
            "confirmed_count": sum(1 for p in self.participants if p.status == "confirmed"),
            "created_at": to_iso_utc(self.created_at),
        }


class GroupParticipant(db.Model):
    __tablename__ = "group_participants"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    group_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("group_reservations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    email = db.Column(db.String(255), nullable=False)
    user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    status = db.Column(db.String(20), nullable=False, default="invited", server_default="invited")
    responded_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    group = db.relationship("GroupReservation", back_populates="participants")

    __table_args__ = (
        UniqueConstraint("group_id", "email", name="uq_group_participants_group_email"),
        CheckConstraint("status IN ('invited', 'confirmed', 'declined')", name="ck_group_part_status_valid"),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "group_id": str(self.group_id),
            "email": self.email,
            "user_id": str(self.user_id) if self.user_id else None,
            "status": self.status,
            "responded_at": to_iso_utc(self.responded_at),
            "created_at": to_iso_utc(self.created_at),
        }


class Notification(db.Model):
    __tablename__ = "notifications"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    event_type = db.Column(db.String(50), nullable=False, index=True)
    title = db.Column(db.String(160), nullable=False)
    message = db.Column(db.Text, nullable=False)
    entity_type = db.Column(db.String(50), nullable=True)
    entity_id = db.Column(db.String(64), nullable=True)
    is_read = db.Column(db.Boolean, nullable=False, default=False, server_default="false", index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow, index=True)

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "user_id": str(self.user_id),
            "event_type": self.event_type,
            "title": self.title,
            "message": self.message,
            "entity_type": self.entity_type,
            "entity_id": self.entity_id,
            "is_read": self.is_read,
            "created_at": to_iso_utc(self.created_at),
        }


class MaintenanceWindow(db.Model):
    __tablename__ = "maintenance_windows"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    resource_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("resources.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    created_by_user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reason = db.Column(db.String(255), nullable=False)
    status = db.Column(db.String(20), nullable=False, default="active", server_default="active")
    started_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    ended_at = db.Column(db.DateTime(timezone=True), nullable=True)

    __table_args__ = (
        CheckConstraint("status IN ('active', 'completed')", name="ck_maintenance_status_valid"),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "resource_id": str(self.resource_id),
            "reason": self.reason,
            "status": self.status,
            "started_at": to_iso_utc(self.started_at),
            "ended_at": to_iso_utc(self.ended_at),
        }
