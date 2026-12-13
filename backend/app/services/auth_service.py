import hashlib
import os
import re
import secrets
from datetime import timedelta
from flask import current_app
from flask_jwt_extended import create_access_token
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash
from app.config import resolve_frontend_base_url
from app.extensions import db
from app.models.auth_security import EmailOTP, PasswordResetToken
from app.models.user import Provider, Role, User, UserRole, canonicalize_role
from app.services.audit_service import record_audit_log
from app.services.email_service import (
    send_password_changed_email,
    send_password_reset_email,
    send_verification_otp_email,
)
from app.services.seed_service import ensure_base_seed_data
from app.utils.errors import AppError
from app.utils.time import utcnow
from app.utils.validators import require_non_empty_string, validate_email

ALLOWED_PUBLIC_ROLES = {"user", "organizer", "consumer", "provider"}
OTP_REGEX = re.compile(r"^\d{6}$")


def _hash_reset_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _issue_access_token_for_user(user: User) -> str:
    canonical = canonicalize_role(user.role)
    return create_access_token(
        identity=str(user.id),
        additional_claims={
            "role": user.role,
            "canonical_role": canonical,
            "roles": user.get_role_names(),
            "assigned_roles": user.get_assigned_roles(),
            "active_mode": user.get_active_mode(),
        },
    )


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


def _issue_email_otp(user: User) -> tuple[EmailOTP, str, int]:
    now = utcnow()
    ttl = int(current_app.config.get("EMAIL_OTP_EXPIRES_SECONDS", 300))

    active_otps = (
        db.session.execute(
            select(EmailOTP).where(
                EmailOTP.user_id == user.id,
                EmailOTP.purpose == "email_verification",
                EmailOTP.consumed_at.is_(None),
            )
        )
        .scalars()
        .all()
    )
    for item in active_otps:
        item.consumed_at = now

    otp_code = f"{secrets.randbelow(1000000):06d}"
    otp_record = EmailOTP(
        user_id=user.id,
        otp_hash=generate_password_hash(otp_code),
        purpose="email_verification",
        attempts=0,
        max_attempts=5,
        expires_at=now + timedelta(seconds=ttl),
        last_sent_at=now,
    )
    db.session.add(otp_record)
    return otp_record, otp_code, max(1, ttl // 60)


def _backoff_failed_otp_cooldown(otp_record: EmailOTP, cooldown: int) -> None:
    otp_record.last_sent_at = utcnow() - timedelta(seconds=cooldown + 1)
    db.session.commit()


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
    cooldown = int(current_app.config.get("EMAIL_OTP_RESEND_COOLDOWN_SECONDS", 60))
    now = utcnow()

    existing = (
        db.session.execute(select(User).where(User.email == email).with_for_update())
        .scalar_one_or_none()
    )

    if existing is not None:
        if existing.email_verified:
            db.session.rollback()
            raise AppError(
                "An account with this email already exists. Please log in.",
                status_code=409,
                code="EMAIL_EXISTS",
            )

        # Case C: Reuse existing unverified account safely without creating duplicates
        existing.full_name = full_name
        existing.password_hash = generate_password_hash(password)

        latest_otp = (
            db.session.execute(
                select(EmailOTP)
                .where(EmailOTP.user_id == existing.id, EmailOTP.purpose == "email_verification")
                .order_by(EmailOTP.created_at.desc())
                .with_for_update()
                .limit(1)
            )
            .scalar_one_or_none()
        )
        if latest_otp is not None and latest_otp.consumed_at is None and latest_otp.expires_at > now:
            elapsed = (now - latest_otp.last_sent_at).total_seconds()
            if elapsed < cooldown:
                retry_after = int(cooldown - elapsed) + 1
                db.session.commit()
                return {
                    "user": existing.to_dict(),
                    "verification_required": True,
                    "resumed_unverified": True,
                    "created_new": False,
                    "email_sent": False,
                    "cooldown_active": True,
                    "cooldown_seconds": retry_after,
                    "delivery_error": None,
                    "message": f"An unverified account already exists for this email. Enter your verification code or resend in {retry_after}s.",
                }

        otp_record, otp_code, expires_minutes = _issue_email_otp(existing)
        record_audit_log(existing.id, "user.registration_resumed", "user", existing.id, {"role": existing.role})
        db.session.commit()

        delivery = send_verification_otp_email(existing.email, existing.full_name, otp_code, expires_minutes=expires_minutes)
        if not delivery.delivered:
            _backoff_failed_otp_cooldown(otp_record, cooldown)
            return {
                "user": existing.to_dict(),
                "verification_required": True,
                "resumed_unverified": True,
                "created_new": False,
                "email_sent": False,
                "cooldown_active": False,
                "cooldown_seconds": 0,
                "delivery_error": delivery.error,
                "message": "We couldn't send your verification code. Please try again.",
            }

        return {
            "user": existing.to_dict(),
            "verification_required": True,
            "resumed_unverified": True,
            "created_new": False,
            "email_sent": True,
            "cooldown_active": False,
            "cooldown_seconds": cooldown,
            "delivery_error": None,
            "message": "Continuing verification. A fresh 6-digit verification code has been sent to your email.",
        }

    # Case A: Create new unverified account (wrap flush + commit so concurrent inserts serialize safely)
    user = User(
        full_name=full_name,
        email=email,
        password_hash=generate_password_hash(password),
        role=role,
        active_mode=canonical.upper(),
        is_active=True,
        email_verified=False,
    )
    try:
        db.session.add(user)
        db.session.flush()

        _ensure_role_membership(user, canonical)
        if canonical == "provider":
            org_name = (
                data.get("organization_name").strip()
                if isinstance(data.get("organization_name"), str) and data.get("organization_name").strip()
                else full_name
            )
            provider_type = (
                data.get("provider_type").strip()
                if isinstance(data.get("provider_type"), str) and data.get("provider_type").strip()
                else ("event_organizer" if role == "organizer" else "general")
            )
            provider = Provider(
                user_id=user.id,
                organization_name=org_name[:160],
                provider_type=provider_type[:60],
                status="approved",
                verified_at=utcnow(),
            )
            db.session.add(provider)

        otp_record, otp_code, expires_minutes = _issue_email_otp(user)
        record_audit_log(user.id, "user.registered", "user", user.id, {"role": role, "canonical_role": canonical})
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        raced = db.session.execute(select(User).where(User.email == email)).scalar_one_or_none()
        if raced is not None and not raced.email_verified:
            return {
                "user": raced.to_dict(),
                "verification_required": True,
                "resumed_unverified": True,
                "created_new": False,
                "email_sent": False,
                "cooldown_active": True,
                "cooldown_seconds": cooldown,
                "delivery_error": None,
                "message": "Account registration is in progress. Please verify your email or retry in a moment.",
            }
        raise AppError("An account with this email already exists. Please log in.", status_code=409, code="EMAIL_EXISTS")

    delivery = send_verification_otp_email(user.email, user.full_name, otp_code, expires_minutes=expires_minutes)
    if not delivery.delivered:
        _backoff_failed_otp_cooldown(otp_record, cooldown)
        return {
            "user": user.to_dict(),
            "verification_required": True,
            "resumed_unverified": False,
            "created_new": True,
            "email_sent": False,
            "cooldown_active": False,
            "cooldown_seconds": 0,
            "delivery_error": delivery.error,
            "message": "We couldn't send your verification code. Please try again.",
        }

    return {
        "user": user.to_dict(),
        "verification_required": True,
        "resumed_unverified": False,
        "created_new": True,
        "email_sent": True,
        "cooldown_active": False,
        "cooldown_seconds": cooldown,
        "delivery_error": None,
        "message": "Account created! A 6-digit verification code has been sent to your email.",
    }


def verify_email_otp(data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    email = validate_email(data.get("email"))
    otp_code = str(data.get("otp", "")).strip()
    if not OTP_REGEX.match(otp_code):
        raise AppError("Please enter a valid 6-digit verification code", status_code=400, code="INVALID_OTP_FORMAT")

    user = User.query.filter_by(email=email).first()
    if user is None:
        raise AppError("Invalid verification code or email", status_code=400, code="INVALID_OTP")

    if user.email_verified:
        access_token = _issue_access_token_for_user(user)
        return {"user": user.to_dict(), "access_token": access_token, "already_verified": True}

    now = utcnow()
    latest_otp = (
        db.session.execute(
            select(EmailOTP)
            .where(
                EmailOTP.user_id == user.id,
                EmailOTP.purpose == "email_verification",
                EmailOTP.consumed_at.is_(None),
            )
            .order_by(EmailOTP.created_at.desc())
            .with_for_update()
            .limit(1)
        )
        .scalar_one_or_none()
    )

    if latest_otp is None:
        db.session.rollback()
        raise AppError("No active verification code found. Please request a new code.", status_code=400, code="OTP_NOT_FOUND")

    if latest_otp.expires_at <= now:
        latest_otp.consumed_at = now
        db.session.commit()
        raise AppError("Verification code has expired. Please request a new code.", status_code=400, code="OTP_EXPIRED")

    if latest_otp.attempts >= latest_otp.max_attempts:
        db.session.rollback()
        raise AppError(
            "Maximum verification attempts exceeded. Please request a new code.",
            status_code=429,
            code="OTP_ATTEMPTS_EXCEEDED",
        )

    if not check_password_hash(latest_otp.otp_hash, otp_code):
        latest_otp.attempts += 1
        remaining = max(0, latest_otp.max_attempts - latest_otp.attempts)
        db.session.commit()
        raise AppError(
            f"Incorrect verification code. {remaining} attempt(s) remaining.",
            status_code=400,
            code="INVALID_OTP",
            details={"attempts_remaining": remaining},
        )

    latest_otp.consumed_at = now
    user.email_verified = True
    user.email_verified_at = now
    record_audit_log(user.id, "user.email_verified", "user", user.id, {})
    db.session.commit()

    access_token = _issue_access_token_for_user(user)
    return {"user": user.to_dict(), "access_token": access_token, "already_verified": False}


def resend_verification_otp(data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    email = validate_email(data.get("email"))
    user = (
        db.session.execute(select(User).where(User.email == email).with_for_update())
        .scalar_one_or_none()
    )
    if user is None or user.email_verified:
        db.session.rollback()
        return {
            "email_sent": False,
            "processed": True,
            "message": "If an unverified account exists for this email, a verification code has been processed.",
        }

    now = utcnow()
    cooldown = int(current_app.config.get("EMAIL_OTP_RESEND_COOLDOWN_SECONDS", 60))
    latest_otp = (
        db.session.execute(
            select(EmailOTP)
            .where(EmailOTP.user_id == user.id, EmailOTP.purpose == "email_verification")
            .order_by(EmailOTP.created_at.desc())
            .with_for_update()
            .limit(1)
        )
        .scalar_one_or_none()
    )
    if latest_otp is not None and latest_otp.expires_at > now:
        elapsed = (now - latest_otp.last_sent_at).total_seconds()
        if elapsed < cooldown:
            retry_after = int(cooldown - elapsed) + 1
            db.session.rollback()
            raise AppError(
                f"Please wait {retry_after} seconds before requesting another verification code.",
                status_code=429,
                code="OTP_RESEND_COOLDOWN",
                details={"retry_after_seconds": retry_after},
            )

    otp_record, otp_code, expires_minutes = _issue_email_otp(user)
    record_audit_log(user.id, "user.otp_resent", "user", user.id, {})
    db.session.commit()

    delivery = send_verification_otp_email(user.email, user.full_name, otp_code, expires_minutes=expires_minutes)
    if not delivery.delivered:
        _backoff_failed_otp_cooldown(otp_record, cooldown)
        raise AppError(
            "We couldn't send your verification code. Please try again.",
            status_code=502,
            code="SMTP_DELIVERY_FAILED",
            details={
                "email_sent": False,
                "cooldown_seconds": 0,
                "delivery_error": delivery.error,
            },
        )
    return {
        "email_sent": True,
        "cooldown_seconds": cooldown,
        "message": "A new 6-digit verification code has been sent to your email.",
    }


def request_password_reset(data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    email = validate_email(data.get("email"))
    user = User.query.filter_by(email=email).first()
    generic_msg = "If an account exists for that email address, password reset instructions have been sent."

    if user is None or not user.is_active:
        return {"processed": True, "email_sent": False, "message": generic_msg}

    now = utcnow()
    ttl = int(current_app.config.get("PASSWORD_RESET_EXPIRES_SECONDS", 900))
    unused_tokens = (
        db.session.execute(
            select(PasswordResetToken).where(
                PasswordResetToken.user_id == user.id,
                PasswordResetToken.used_at.is_(None),
            )
        )
        .scalars()
        .all()
    )
    for tok in unused_tokens:
        tok.used_at = now

    raw_token = secrets.token_urlsafe(32)
    token_row = PasswordResetToken(
        user_id=user.id,
        token_hash=_hash_reset_token(raw_token),
        expires_at=now + timedelta(seconds=ttl),
    )
    db.session.add(token_row)
    record_audit_log(user.id, "user.password_reset_requested", "user", user.id, {})
    db.session.commit()

    is_prod = (
        not current_app.config.get("DEBUG", False)
        and not current_app.config.get("TESTING", False)
    ) or os.getenv("FLASK_ENV", "").strip().lower() == "production"
    frontend_base = resolve_frontend_base_url(
        current_app.config.get("FRONTEND_BASE_URL"),
        is_production=is_prod,
    )
    reset_url = f"{frontend_base}/reset-password?token={raw_token}"
    delivery = send_password_reset_email(user.email, user.full_name, reset_url, expires_minutes=max(1, ttl // 60))
    return {
        "processed": True,
        "email_sent": delivery.delivered,
        "message": generic_msg,
    }


def reset_password_with_token(data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    raw_token = require_non_empty_string(data.get("token"), "Reset token", max_length=256)
    new_password = data.get("new_password")
    confirm_password = data.get("confirm_password")
    if not isinstance(new_password, str) or len(new_password) < 8:
        raise AppError("New password must be at least 8 characters long", status_code=400, code="WEAK_PASSWORD")
    if len(new_password) > 128:
        raise AppError("New password must be at most 128 characters", status_code=400, code="INVALID_PASSWORD")
    if confirm_password is not None and new_password != confirm_password:
        raise AppError("Passwords do not match", status_code=400, code="PASSWORD_MISMATCH")

    now = utcnow()
    token_row = (
        db.session.execute(
            select(PasswordResetToken)
            .where(PasswordResetToken.token_hash == _hash_reset_token(raw_token))
            .with_for_update()
        )
        .scalar_one_or_none()
    )
    if token_row is None:
        db.session.rollback()
        raise AppError("Invalid or expired password reset token", status_code=400, code="INVALID_RESET_TOKEN")
    if token_row.used_at is not None:
        db.session.rollback()
        raise AppError("This password reset token has already been used", status_code=400, code="RESET_TOKEN_USED")
    if token_row.expires_at <= now:
        token_row.used_at = now
        db.session.commit()
        raise AppError("This password reset token has expired", status_code=400, code="RESET_TOKEN_EXPIRED")

    user = db.session.get(User, token_row.user_id)
    if user is None or not user.is_active:
        db.session.rollback()
        raise AppError("Account is unavailable", status_code=400, code="INVALID_RESET_TOKEN")

    user.password_hash = generate_password_hash(new_password)
    token_row.used_at = now
    record_audit_log(user.id, "user.password_reset_completed", "user", user.id, {})
    db.session.commit()

    delivery = send_password_changed_email(user.email, user.full_name)
    return {
        "password_updated": True,
        "confirmation_email_sent": delivery.delivered,
    }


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
    if current_app.config.get("REQUIRE_EMAIL_VERIFICATION", True) and not user.email_verified:
        raise AppError(
            "Please verify your email address with the 6-digit OTP before signing in.",
            status_code=403,
            code="EMAIL_NOT_VERIFIED",
            details={"email": user.email, "verification_required": True},
        )

    access_token = _issue_access_token_for_user(user)
    return {"user": user.to_dict(), "access_token": access_token}


def enable_secondary_role(current_user: User, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    raw_role = data.get("role")
    if not isinstance(raw_role, str) or not raw_role.strip():
        raise AppError("Target role ('CONSUMER' or 'PROVIDER') is required", status_code=400, code="INVALID_ROLE")

    target_canonical = canonicalize_role(raw_role)
    if target_canonical == "admin":
        raise AppError("Cannot self-assign ADMIN role", status_code=403, code="FORBIDDEN")
    if target_canonical not in {"consumer", "provider"}:
        raise AppError("Role must be 'CONSUMER' or 'PROVIDER'", status_code=400, code="INVALID_ROLE")

    user = db.session.execute(select(User).where(User.id == current_user.id).with_for_update()).scalar_one()
    _ensure_role_membership(user, target_canonical)

    if target_canonical == "provider" and user.provider_profile is None:
        org_name = (
            data.get("organization_name").strip()
            if isinstance(data.get("organization_name"), str) and data.get("organization_name").strip()
            else user.full_name
        )
        provider_type = (
            data.get("provider_type").strip()
            if isinstance(data.get("provider_type"), str) and data.get("provider_type").strip()
            else "general"
        )
        db.session.add(
            Provider(
                user_id=user.id,
                organization_name=org_name[:160],
                provider_type=provider_type[:60],
                status="approved",
                verified_at=utcnow(),
            )
        )

    switch_to_enabled = data.get("switch_to_enabled", True)
    if switch_to_enabled:
        user.active_mode = target_canonical.upper()
    elif not user.active_mode:
        user.active_mode = canonicalize_role(user.role).upper()

    db.session.flush()
    db.session.refresh(user)
    record_audit_log(
        user.id,
        "user.role_enabled",
        "user",
        user.id,
        {"enabled_role": target_canonical.upper(), "active_mode": user.get_active_mode()},
    )
    db.session.commit()

    access_token = _issue_access_token_for_user(user)
    return {
        "user": user.to_dict(),
        "access_token": access_token,
        "enabled_role": target_canonical.upper(),
    }


def switch_active_mode(current_user: User, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    raw_mode = data.get("active_mode") or data.get("mode")
    if not isinstance(raw_mode, str) or not raw_mode.strip():
        raise AppError("active_mode is required", status_code=400, code="INVALID_MODE")

    target_canonical = canonicalize_role(raw_mode)
    if target_canonical not in {"consumer", "provider", "admin"}:
        raise AppError("active_mode must be 'CONSUMER', 'PROVIDER', or 'ADMIN'", status_code=400, code="INVALID_MODE")

    target_mode = target_canonical.upper()
    user = db.session.execute(select(User).where(User.id == current_user.id).with_for_update()).scalar_one()

    if target_mode not in user.get_assigned_roles():
        db.session.rollback()
        raise AppError(
            f"You cannot switch to {target_mode} mode because that role is not enabled on your account.",
            status_code=403,
            code="ROLE_NOT_ASSIGNED",
        )

    user.active_mode = target_mode
    record_audit_log(user.id, "user.active_mode_switched", "user", user.id, {"active_mode": target_mode})
    db.session.commit()

    access_token = _issue_access_token_for_user(user)
    return {"user": user.to_dict(), "access_token": access_token}
