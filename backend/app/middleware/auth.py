from functools import wraps
from flask import current_app
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request
from app.extensions import db, jwt
from app.models.user import Provider, User, canonicalize_role
from app.utils.errors import AppError
from app.utils.responses import error_response
from app.utils.validators import parse_uuid


def register_jwt_handlers() -> None:
    @jwt.unauthorized_loader
    def handle_missing_token(reason: str):
        return error_response("Missing or invalid authorization token", status_code=401, code="UNAUTHORIZED")

    @jwt.invalid_token_loader
    def handle_invalid_token(reason: str):
        return error_response("Invalid authentication token", status_code=401, code="INVALID_TOKEN")

    @jwt.expired_token_loader
    def handle_expired_token(jwt_header, jwt_payload):
        return error_response("Authentication token has expired", status_code=401, code="TOKEN_EXPIRED")

    @jwt.revoked_token_loader
    def handle_revoked_token(jwt_header, jwt_payload):
        return error_response("Authentication token has been revoked", status_code=401, code="TOKEN_REVOKED")


def get_current_user() -> User:
    identity = get_jwt_identity()
    if not identity:
        raise AppError("Authentication required", status_code=401, code="UNAUTHORIZED")
    user_id = parse_uuid(identity, "user ID")
    user = db.session.get(User, user_id)
    if user is None:
        raise AppError("Authenticated user not found", status_code=401, code="UNAUTHORIZED")
    if not user.is_active:
        raise AppError("Your account has been suspended", status_code=403, code="ACCOUNT_SUSPENDED")
    if current_app.config.get("REQUIRE_EMAIL_VERIFICATION", True) and not user.email_verified:
        raise AppError(
            "Please verify your email address before accessing protected features",
            status_code=403,
            code="EMAIL_NOT_VERIFIED",
        )
    return user


def user_has_any_role(user: User, allowed_roles: tuple[str, ...]) -> bool:
    allowed_canonical = {canonicalize_role(r) for r in allowed_roles}
    user_roles = set(user.get_role_names())
    return not user_roles.isdisjoint(allowed_canonical)


def require_approved_provider(user: User) -> Provider:
    provider = user.provider_profile
    if provider is None:
        raise AppError(
            "Provider profile is required for this operation",
            status_code=403,
            code="PROVIDER_REQUIRED",
        )
    if provider.status == "suspended":
        raise AppError(
            "Your provider account is suspended and cannot manage resources",
            status_code=403,
            code="PROVIDER_SUSPENDED",
        )
    if provider.status != "approved":
        raise AppError(
            "Your provider account is awaiting administrator approval",
            status_code=403,
            code="PROVIDER_PENDING",
        )
    return provider


def require_auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        verify_jwt_in_request()
        user = get_current_user()
        return fn(*args, current_user=user, **kwargs)

    return wrapper


def require_role(*roles: str):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            verify_jwt_in_request()
            user = get_current_user()
            if not user_has_any_role(user, roles):
                raise AppError(
                    "You do not have permission to perform this action",
                    status_code=403,
                    code="FORBIDDEN",
                )
            return fn(*args, current_user=user, **kwargs)

        return wrapper

    return decorator
