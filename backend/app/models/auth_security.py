import uuid
from sqlalchemy import CheckConstraint
from app.extensions import db
from app.utils.time import to_iso_utc, utcnow


class EmailOTP(db.Model):
    __tablename__ = "email_otps"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    otp_hash = db.Column(db.String(255), nullable=False)
    purpose = db.Column(db.String(40), nullable=False, default="email_verification", server_default="email_verification")
    attempts = db.Column(db.Integer, nullable=False, default=0, server_default="0")
    max_attempts = db.Column(db.Integer, nullable=False, default=5, server_default="5")
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    last_sent_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    consumed_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user = db.relationship("User")

    __table_args__ = (
        CheckConstraint("attempts >= 0", name="ck_email_otps_attempts_non_neg"),
        CheckConstraint("max_attempts > 0", name="ck_email_otps_max_attempts_pos"),
    )


class PasswordResetToken(db.Model):
    __tablename__ = "password_reset_tokens"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    token_hash = db.Column(db.String(128), nullable=False, unique=True, index=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    used_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user = db.relationship("User")

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "user_id": str(self.user_id),
            "expires_at": to_iso_utc(self.expires_at),
            "used_at": to_iso_utc(self.used_at),
            "created_at": to_iso_utc(self.created_at),
        }
