from functools import wraps
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request
from app.extensions import db, jwt
from app.models.user import User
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
    return user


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
            if user.role not in roles:
                raise AppError(
                    "You do not have permission to perform this action",
                    status_code=403,
                    code="FORBIDDEN",
                )
            return fn(*args, current_user=user, **kwargs)

        return wrapper

    return decorator
