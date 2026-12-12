import uuid
from sqlalchemy import CheckConstraint
from app.extensions import db
from app.utils.time import compute_event_display_status, to_iso_utc, utcnow


class Event(db.Model):
    __tablename__ = "events"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organizer_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    name = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, nullable=False)
    location = db.Column(db.String(255), nullable=False)
    event_date = db.Column(db.DateTime(timezone=True), nullable=False, index=True)
    capacity = db.Column(db.Integer, nullable=False)
    remaining_seats = db.Column(db.Integer, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    organizer = db.relationship("User", back_populates="events")
    holds = db.relationship("Hold", back_populates="event", lazy="dynamic")
    bookings = db.relationship("Booking", back_populates="event", lazy="dynamic")

    __table_args__ = (
        CheckConstraint("capacity > 0", name="ck_events_capacity_positive"),
        CheckConstraint("remaining_seats >= 0", name="ck_events_remaining_non_negative"),
        CheckConstraint("remaining_seats <= capacity", name="ck_events_remaining_lte_capacity"),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "organizer_id": str(self.organizer_id),
            "organizer_name": self.organizer.full_name if self.organizer else None,
            "name": self.name,
            "description": self.description,
            "location": self.location,
            "event_date": to_iso_utc(self.event_date),
            "capacity": self.capacity,
            "remaining_seats": self.remaining_seats,
            "available_seats": self.remaining_seats,
            "status": compute_event_display_status("active", self.event_date),
            "created_at": to_iso_utc(self.created_at),
        }
