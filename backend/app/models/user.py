import uuid
from sqlalchemy import CheckConstraint
from app.extensions import db
from app.utils.time import to_iso_utc, utcnow


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    full_name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(255), nullable=False, unique=True, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(20), nullable=False, default="user", server_default="user")
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    events = db.relationship("Event", back_populates="organizer", lazy="dynamic")
    holds = db.relationship("Hold", back_populates="user", lazy="dynamic")
    bookings = db.relationship("Booking", back_populates="user", lazy="dynamic")

    __table_args__ = (
        CheckConstraint("role IN ('user', 'organizer')", name="ck_users_role_valid"),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "full_name": self.full_name,
            "email": self.email,
            "role": self.role,
            "created_at": to_iso_utc(self.created_at),
        }
