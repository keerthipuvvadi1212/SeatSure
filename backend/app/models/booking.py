import secrets
import string
import uuid
from sqlalchemy import CheckConstraint, UniqueConstraint
from app.extensions import db
from app.utils.time import to_iso_utc, utcnow


def generate_reference_code() -> str:
    """Generate a readable, unique-looking booking reference code like SS-7K9P2M4Q."""
    alphabet = string.ascii_uppercase + string.digits
    token = "".join(secrets.choice(alphabet) for _ in range(8))
    return f"SS-{token}"


class Booking(db.Model):
    __tablename__ = "bookings"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    reference_code = db.Column(db.String(20), nullable=False, unique=True, default=generate_reference_code)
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
    hold_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("holds.id", ondelete="RESTRICT"),
        nullable=False,
    )
    quantity = db.Column(db.Integer, nullable=False)
    seat_labels = db.Column(db.JSON, nullable=True)
    idempotency_key = db.Column(db.String(128), nullable=False)
    status = db.Column(db.String(20), nullable=False, default="confirmed", server_default="confirmed", index=True)
    checkin_token = db.Column(db.String(64), nullable=True, unique=True)
    checked_in_at = db.Column(db.DateTime(timezone=True), nullable=True)
    checked_in_by = db.Column(db.Uuid(as_uuid=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user = db.relationship("User", back_populates="bookings")
    event = db.relationship("Event", back_populates="bookings")
    hold = db.relationship("Hold", back_populates="booking")

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_bookings_quantity_positive"),
        CheckConstraint("status IN ('confirmed', 'cancelled')", name="ck_bookings_status_valid"),
        UniqueConstraint("hold_id", name="uq_bookings_hold_id"),
        UniqueConstraint("user_id", "idempotency_key", name="uq_bookings_user_idempotency_key"),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "reference_code": self.reference_code,
            "user_id": str(self.user_id),
            "event_id": str(self.event_id),
            "event_name": self.event.name if self.event else None,
            "event_location": self.event.location if self.event else None,
            "event_date": to_iso_utc(self.event.event_date) if self.event else None,
            "hold_id": str(self.hold_id),
            "quantity": self.quantity,
            "seat_labels": self.seat_labels or [],
            "idempotency_key": self.idempotency_key,
            "status": self.status,
            "checkin_token": self.checkin_token,
            "checked_in_at": to_iso_utc(self.checked_in_at),
            "created_at": to_iso_utc(self.created_at),
        }
