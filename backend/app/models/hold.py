import uuid
from sqlalchemy import CheckConstraint, Index
from app.extensions import db
from app.utils.time import to_iso_utc, utcnow


class Hold(db.Model):
    __tablename__ = "holds"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    event_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("events.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    quantity = db.Column(db.Integer, nullable=False)
    seat_labels = db.Column(db.JSON, nullable=True)
    status = db.Column(db.String(20), nullable=False, default="active", server_default="active", index=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user = db.relationship("User", back_populates="holds")
    event = db.relationship("Event", back_populates="holds")
    booking = db.relationship("Booking", back_populates="hold", uselist=False)

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_holds_quantity_positive"),
        CheckConstraint(
            "status IN ('active', 'confirmed', 'cancelled', 'expired')",
            name="ck_holds_status_valid",
        ),
        Index("ix_holds_event_status_expires", "event_id", "status", "expires_at"),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "user_id": str(self.user_id),
            "event_id": str(self.event_id),
            "event_name": self.event.name if self.event else None,
            "event_location": self.event.location if self.event else None,
            "event_date": to_iso_utc(self.event.event_date) if self.event else None,
            "quantity": self.quantity,
            "seat_labels": self.seat_labels or [],
            "status": self.status,
            "expires_at": to_iso_utc(self.expires_at),
            "created_at": to_iso_utc(self.created_at),
            "booking_id": str(self.booking.id) if self.booking else None,
        }
