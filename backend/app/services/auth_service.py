from flask_jwt_extended import create_access_token
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash
from app.extensions import db
from app.models.user import User
from app.utils.errors import AppError
from app.utils.validators import require_non_empty_string, validate_email

ALLOWED_ROLES = {"user", "organizer"}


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

    role = data.get("role", "user")
    if not isinstance(role, str) or role.strip().lower() not in ALLOWED_ROLES:
        raise AppError("Role must be either 'user' or 'organizer'", status_code=400, code="INVALID_ROLE")
    role = role.strip().lower()

    existing = User.query.filter_by(email=email).first()
    if existing is not None:
        raise AppError("An account with this email already exists", status_code=409, code="EMAIL_EXISTS")

    user = User(
        full_name=full_name,
        email=email,
        password_hash=generate_password_hash(password),
        role=role,
    )
    db.session.add(user)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        raise AppError("An account with this email already exists", status_code=409, code="EMAIL_EXISTS")

    access_token = create_access_token(identity=str(user.id), additional_claims={"role": user.role})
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

    access_token = create_access_token(identity=str(user.id), additional_claims={"role": user.role})
    return {"user": user.to_dict(), "access_token": access_token}
