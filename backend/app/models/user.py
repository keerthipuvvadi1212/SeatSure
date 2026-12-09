import uuid
from sqlalchemy import CheckConstraint, UniqueConstraint
from app.extensions import db
from app.utils.time import to_iso_utc, utcnow

LEGACY_TO_CANONICAL_ROLE = {
    "user": "consumer",
    "consumer": "consumer",
    "organizer": "provider",
    "provider": "provider",
    "admin": "admin",
}


def canonicalize_role(role: str | None) -> str:
    if not role:
        return "consumer"
    return LEGACY_TO_CANONICAL_ROLE.get(role.strip().lower(), role.strip().lower())


class Role(db.Model):
    __tablename__ = "roles"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = db.Column(db.String(32), nullable=False, unique=True, index=True)
    description = db.Column(db.String(255), nullable=False, default="")
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user_roles = db.relationship("UserRole", back_populates="role", cascade="all, delete-orphan")


class UserRole(db.Model):
    __tablename__ = "user_roles"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("roles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user = db.relationship("User", back_populates="user_roles")
    role = db.relationship("Role", back_populates="user_roles")

    __table_args__ = (UniqueConstraint("user_id", "role_id", name="uq_user_roles_user_role"),)


class Provider(db.Model):
    __tablename__ = "providers"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = db.Column(
        db.Uuid(as_uuid=True),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    organization_name = db.Column(db.String(160), nullable=False)
    provider_type = db.Column(db.String(60), nullable=False, default="general", server_default="general")
    status = db.Column(db.String(20), nullable=False, default="approved", server_default="approved", index=True)
    verified_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user = db.relationship("User", back_populates="provider_profile")
    resources = db.relationship("Resource", back_populates="provider", lazy="dynamic")

    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'approved', 'suspended')",
            name="ck_providers_status_valid",
        ),
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "user_id": str(self.user_id),
            "owner_name": self.user.full_name if self.user else None,
            "owner_email": self.user.email if self.user else None,
            "organization_name": self.organization_name,
            "provider_type": self.provider_type,
            "status": self.status,
            "verified_at": to_iso_utc(self.verified_at),
            "created_at": to_iso_utc(self.created_at),
        }


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    full_name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(255), nullable=False, unique=True, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(20), nullable=False, default="user", server_default="user")
    active_mode = db.Column(db.String(20), nullable=False, default="CONSUMER", server_default="CONSUMER")
    is_active = db.Column(db.Boolean, nullable=False, default=True, server_default="true")
    email_verified = db.Column(db.Boolean, nullable=False, default=False, server_default="true")
    email_verified_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    events = db.relationship("Event", back_populates="organizer", lazy="dynamic")
    holds = db.relationship("Hold", back_populates="user", lazy="dynamic")
    bookings = db.relationship("Booking", back_populates="user", lazy="dynamic")
    user_roles = db.relationship("UserRole", back_populates="user", cascade="all, delete-orphan")
    provider_profile = db.relationship("Provider", back_populates="user", uselist=False)
    resource_holds = db.relationship("ResourceHold", back_populates="user", lazy="dynamic")
    reservations = db.relationship("Reservation", back_populates="user", lazy="dynamic")

    __table_args__ = (
        CheckConstraint(
            "role IN ('user', 'organizer', 'consumer', 'provider', 'admin')",
            name="ck_users_role_valid",
        ),
        CheckConstraint(
            "active_mode IN ('CONSUMER', 'PROVIDER', 'ADMIN')",
            name="ck_users_active_mode_valid",
        ),
    )

    def get_role_names(self) -> list[str]:
        names = {ur.role.name for ur in self.user_roles if ur.role}
        names.add(canonicalize_role(self.role))
        return sorted(names)

    def get_assigned_roles(self) -> list[str]:
        return [r.upper() for r in self.get_role_names()]

    def get_active_mode(self) -> str:
        assigned = self.get_assigned_roles()
        mode = (self.active_mode or "").strip().upper()
        if mode in assigned:
            return mode
        primary = canonicalize_role(self.role).upper()
        if primary in assigned:
            return primary
        return assigned[0] if assigned else "CONSUMER"

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "full_name": self.full_name,
            "email": self.email,
            "role": self.role,
            "canonical_role": canonicalize_role(self.role),
            "roles": self.get_role_names(),
            "assigned_roles": self.get_assigned_roles(),
            "active_mode": self.get_active_mode(),
            "is_active": self.is_active,
            "email_verified": self.email_verified,
            "email_verified_at": to_iso_utc(self.email_verified_at),
            "provider": self.provider_profile.to_dict() if self.provider_profile else None,
            "created_at": to_iso_utc(self.created_at),
        }
