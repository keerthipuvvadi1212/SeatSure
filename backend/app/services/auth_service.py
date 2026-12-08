from flask_jwt_extended import create_access_token
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash
from app.extensions import db
from app.models.user import Provider, Role, User, UserRole, canonicalize_role
from app.services.audit_service import record_audit_log
from app.services.seed_service import ensure_base_seed_data
from app.utils.errors import AppError
from app.utils.time import utcnow
from app.utils.validators import require_non_empty_string, validate_email

ALLOWED_PUBLIC_ROLES = {"user", "organizer", "consumer", "provider"}


def _ensure_role_membership(user: User, role_name: str) -> None:
    role_obj = db.session.execute(select(Role).where(Role.name == role_name)).scalar_one_or_none()
    if role_obj is None:
        ensure_base_seed_data()
        role_obj = db.session.execute(select(Role).where(Role.name == role_name)).scalar_one()
    existing = db.session.execute(
        select(UserRole).where(UserRole.user_id == user.id, UserRole.role_id == role_obj.id)
    ).scalar_one_or_none()
    if existing is None:
        db.session.add(UserRole(user_id=user.id, role_id=role_obj.id))


def register_user(data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    full_name = require_non_empty_string(data.get("full_name"), "Full name", max_length=120)
    email = validate_email(data.get("email"))
    password = data.get("password")
    if not isinstance(password, str) or len(password) < 8:
        raise AppError("Password must be at least 8 characters long", status_code=400, code="WEAK_PASSWORD")
    if len(password) > 128:
        raise AppError("Password must be at most 128 characters", status_code=400, code="INVALID_PASSWORD")

    raw_role = data.get("role", "consumer")
    if not isinstance(raw_role, str) or raw_role.strip().lower() not in ALLOWED_PUBLIC_ROLES:
        raise AppError(
            "Role must be 'consumer', 'provider', 'user', or 'organizer'",
            status_code=400,
            code="INVALID_ROLE",
        )
    role = raw_role.strip().lower()
    canonical = canonicalize_role(role)

    existing = User.query.filter_by(email=email).first()
    if existing is not None:
        raise AppError("An account with this email already exists", status_code=409, code="EMAIL_EXISTS")

    user = User(
        full_name=full_name,
        email=email,
        password_hash=generate_password_hash(password),
        role=role,
        is_active=True,
    )
    db.session.add(user)
    db.session.flush()

    _ensure_role_membership(user, canonical)
    if canonical == "provider":
        org_name = (data.get("organization_name") or full_name).strip() if isinstance(data.get("organization_name"), str) else full_name
        provider_type = (data.get("provider_type") or ("event_organizer" if role == "organizer" else "general")).strip()
        provider = Provider(
            user_id=user.id,
            organization_name=org_name[:160] or full_name,
            provider_type=provider_type[:60] or "general",
            status="approved",
            verified_at=utcnow(),
        )
        db.session.add(provider)

    record_audit_log(user.id, "user.registered", "user", user.id, {"role": role, "canonical_role": canonical})

    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        raise AppError("An account with this email already exists", status_code=409, code="EMAIL_EXISTS")

    access_token = create_access_token(
        identity=str(user.id),
        additional_claims={"role": user.role, "canonical_role": canonical, "roles": user.get_role_names()},
    )
    return {"user": user.to_dict(), "access_token": access_token}


def authenticate_user(data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    email = validate_email(data.get("email"))
    password = data.get("password")
    if not isinstance(password, str) or not password:
        raise AppError("Password is required", status_code=400, code="VALIDATION_ERROR")

    user = User.query.filter_by(email=email).first()
    if user is None or not check_password_hash(user.password_hash, password):
        raise AppError("Invalid email or password", status_code=401, code="INVALID_CREDENTIALS")
    if not user.is_active:
        raise AppError("Your account has been suspended", status_code=403, code="ACCOUNT_SUSPENDED")

    canonical = canonicalize_role(user.role)
    access_token = create_access_token(
        identity=str(user.id),
        additional_claims={"role": user.role, "canonical_role": canonical, "roles": user.get_role_names()},
    )
    return {"user": user.to_dict(), "access_token": access_token}
