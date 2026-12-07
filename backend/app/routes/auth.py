from flask import Blueprint, request
from app.extensions import limiter
from app.middleware.auth import require_auth
from app.models.user import User
from app.services.auth_service import authenticate_user, register_user
from app.utils.responses import success_response

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")


@auth_bp.post("/register")
@limiter.limit("20 per minute")
def register():
    payload = request.get_json(silent=True)
    result = register_user(payload)
    return success_response(result, message="Account registered successfully", status_code=201)


@auth_bp.post("/login")
@limiter.limit("30 per minute")
def login():
    payload = request.get_json(silent=True)
    result = authenticate_user(payload)
    return success_response(result, message="Logged in successfully", status_code=200)


@auth_bp.get("/me")
@require_auth
def me(current_user: User):
    return success_response({"user": current_user.to_dict()}, message="Authenticated user fetched")
