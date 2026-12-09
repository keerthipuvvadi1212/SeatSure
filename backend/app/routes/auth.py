from flask import Blueprint, request
from app.extensions import limiter
from app.middleware.auth import require_auth
from app.models.user import User
from app.services.auth_service import (
    authenticate_user,
    enable_secondary_role,
    register_user,
    request_password_reset,
    resend_verification_otp,
    reset_password_with_token,
    switch_active_mode,
    verify_email_otp,
)
from app.utils.responses import success_response

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")


@auth_bp.post("/register")
@limiter.limit("20 per minute")
def register():
    payload = request.get_json(silent=True)
    result = register_user(payload)
    status_code = 201 if result.get("created_new", True) else 200
    msg = result.get("message") or (
        "Account registered. A 6-digit verification code has been sent to your email."
        if result.get("email_sent")
        else "We couldn't send your verification code. Please try again."
    )
    return success_response(result, message=msg, status_code=status_code)


@auth_bp.post("/verify-email")
@limiter.limit("15 per minute")
def verify_email():
    payload = request.get_json(silent=True)
    result = verify_email_otp(payload)
    return success_response(result, message="Email verified successfully", status_code=200)


@auth_bp.post("/resend-otp")
@limiter.limit("10 per minute")
def resend_otp():
    payload = request.get_json(silent=True)
    result = resend_verification_otp(payload)
    return success_response(result, message=result.get("message", "Verification code processed"), status_code=200)


@auth_bp.post("/forgot-password")
@limiter.limit("10 per minute")
def forgot_password():
    payload = request.get_json(silent=True)
    result = request_password_reset(payload)
    return success_response(result, message=result.get("message", "Password reset processed"), status_code=200)


@auth_bp.post("/reset-password")
@limiter.limit("10 per minute")
def reset_password():
    payload = request.get_json(silent=True)
    result = reset_password_with_token(payload)
    return success_response(result, message="Your password has been reset successfully", status_code=200)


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


@auth_bp.post("/roles/enable")
@require_auth
@limiter.limit("15 per minute")
def enable_role_route(current_user: User):
    payload = request.get_json(silent=True)
    result = enable_secondary_role(current_user, payload)
    return success_response(
        result,
        message=f"{result['enabled_role']} role enabled on your account",
        status_code=200,
    )


@auth_bp.put("/active-mode")
@auth_bp.post("/active-mode")
@require_auth
def switch_active_mode_route(current_user: User):
    payload = request.get_json(silent=True)
    result = switch_active_mode(current_user, payload)
    return success_response(
        result,
        message=f"Switched active mode to {result['user']['active_mode']}",
        status_code=200,
    )
