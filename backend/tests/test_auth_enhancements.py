from datetime import timedelta
from app.extensions import db
from app.models.auth_security import EmailOTP, PasswordResetToken
from app.models.user import User
from app.services.email_service import EmailDeliveryResult
from app.utils.time import utcnow


def test_otp_registration_verify_and_unverified_block(app, client, monkeypatch):
    captured = {}

    def fake_send_otp(to_email, full_name, otp_code, expires_minutes=5):
        captured["email"] = to_email
        captured["otp"] = otp_code
        return EmailDeliveryResult(delivered=True)

    monkeypatch.setattr("app.services.auth_service.send_verification_otp_email", fake_send_otp)

    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Priya Nair",
            "email": "priya@example.com",
            "password": "Password123!",
            "role": "consumer",
        },
    )
    assert reg.status_code == 201
    data = reg.get_json()["data"]
    assert data["verification_required"] is True
    assert data["email_sent"] is True
    assert "access_token" not in data
    assert captured["email"] == "priya@example.com"
    assert len(captured["otp"]) == 6

    # Unverified login blocked
    login_blocked = client.post(
        "/api/auth/login",
        json={"email": "priya@example.com", "password": "Password123!"},
    )
    assert login_blocked.status_code == 403
    assert login_blocked.get_json()["code"] == "EMAIL_NOT_VERIFIED"

    # Even a forged or previously obtained JWT for an unverified account must be blocked by middleware
    with app.app_context():
        from flask_jwt_extended import create_access_token

        u = User.query.filter_by(email="priya@example.com").first()
        unverified_token = create_access_token(identity=str(u.id))

    blocked_me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {unverified_token}"})
    assert blocked_me.status_code == 403
    assert blocked_me.get_json()["code"] == "EMAIL_NOT_VERIFIED"

    # Verify with valid OTP
    verify_res = client.post(
        "/api/auth/verify-email",
        json={"email": "priya@example.com", "otp": captured["otp"]},
    )
    assert verify_res.status_code == 200
    v_data = verify_res.get_json()["data"]
    assert v_data["access_token"]
    assert v_data["user"]["email_verified"] is True

    # Normal login now works without requiring OTP again
    login_ok = client.post(
        "/api/auth/login",
        json={"email": "priya@example.com", "password": "Password123!"},
    )
    assert login_ok.status_code == 200
    assert login_ok.get_json()["data"]["access_token"]


def test_otp_invalid_attempts_limit_and_expiry(app, client, monkeypatch):
    monkeypatch.setattr(
        "app.services.auth_service.send_verification_otp_email",
        lambda *a, **k: EmailDeliveryResult(delivered=True),
    )

    client.post(
        "/api/auth/register",
        json={"full_name": "Karan", "email": "karan@example.com", "password": "Password123!"},
    )

    # 5 wrong attempts lock out the OTP
    for _ in range(5):
        wrong = client.post(
            "/api/auth/verify-email",
            json={"email": "karan@example.com", "otp": "000000"},
        )
        assert wrong.status_code in (400, 429)

    locked = client.post(
        "/api/auth/verify-email",
        json={"email": "karan@example.com", "otp": "999999"},
    )
    assert locked.status_code == 429
    assert locked.get_json()["code"] == "OTP_ATTEMPTS_EXCEEDED"

    # Force expiry on latest OTP after resetting cooldown
    with app.app_context():
        user = User.query.filter_by(email="karan@example.com").first()
        otp = EmailOTP.query.filter_by(user_id=user.id, consumed_at=None).first()
        otp.last_sent_at = utcnow() - timedelta(seconds=90)
        db.session.commit()

    resend = client.post("/api/auth/resend-otp", json={"email": "karan@example.com"})
    assert resend.status_code == 200

    with app.app_context():
        user = User.query.filter_by(email="karan@example.com").first()
        otp = EmailOTP.query.filter_by(user_id=user.id, consumed_at=None).first()
        otp.expires_at = utcnow() - timedelta(seconds=5)
        db.session.commit()

    expired = client.post(
        "/api/auth/verify-email",
        json={"email": "karan@example.com", "otp": "123456"},
    )
    assert expired.status_code == 400
    assert expired.get_json()["code"] == "OTP_EXPIRED"


def test_otp_resend_cooldown_enforced(app, client, monkeypatch):
    monkeypatch.setattr(
        "app.services.auth_service.send_verification_otp_email",
        lambda *a, **k: EmailDeliveryResult(delivered=True),
    )
    client.post(
        "/api/auth/register",
        json={"full_name": "Cooldown User", "email": "cool@example.com", "password": "Password123!"},
    )
    too_soon = client.post("/api/auth/resend-otp", json={"email": "cool@example.com"})
    assert too_soon.status_code == 429
    assert too_soon.get_json()["code"] == "OTP_RESEND_COOLDOWN"


def test_forgot_and_reset_password_single_use_and_anti_enumeration(app, client, register_and_login, monkeypatch):
    register_and_login("Rohan Das", "rohan@example.com", password="OldPassword123!")

    captured = {}

    def fake_reset_email(to_email, full_name, reset_url, expires_minutes=15):
        captured["email"] = to_email
        captured["reset_url"] = reset_url
        captured["token"] = reset_url.split("token=")[-1]
        return EmailDeliveryResult(delivered=True)

    monkeypatch.setattr("app.services.auth_service.send_password_reset_email", fake_reset_email)
    monkeypatch.setattr(
        "app.services.auth_service.send_password_changed_email",
        lambda *a, **k: EmailDeliveryResult(delivered=True),
    )

    # Unknown email must return identical 200 generic message (no enumeration)
    unknown = client.post("/api/auth/forgot-password", json={"email": "nobody@example.com"})
    assert unknown.status_code == 200

    req = client.post("/api/auth/forgot-password", json={"email": "rohan@example.com"})
    assert req.status_code == 200
    assert "token" in captured

    # Reset token must NOT be stored in plaintext in DB
    with app.app_context():
        rec = PasswordResetToken.query.first()
        assert rec is not None
        assert rec.token_hash != captured["token"]

    # Complete reset
    reset = client.post(
        "/api/auth/reset-password",
        json={"token": captured["token"], "new_password": "NewPassword456!"},
    )
    assert reset.status_code == 200

    # Token cannot be reused
    replay = client.post(
        "/api/auth/reset-password",
        json={"token": captured["token"], "new_password": "AnotherPassword789!"},
    )
    assert replay.status_code == 400
    assert replay.get_json()["code"] == "RESET_TOKEN_USED"

    # Old password rejected, new password works
    old_login = client.post(
        "/api/auth/login",
        json={"email": "rohan@example.com", "password": "OldPassword123!"},
    )
    assert old_login.status_code == 401

    new_login = client.post(
        "/api/auth/login",
        json={"email": "rohan@example.com", "password": "NewPassword456!"},
    )
    assert new_login.status_code == 200


def test_smtp_unconfigured_reports_honest_failure(app, client, monkeypatch):
    monkeypatch.setitem(app.config, "SMTP_HOST", "")
    res = client.post(
        "/api/auth/register",
        json={"full_name": "SMTP Test", "email": "smtpcheck@example.com", "password": "Password123!"},
    )
    assert res.status_code == 201
    data = res.get_json()["data"]
    assert data["email_sent"] is False
    assert data["delivery_error"] is not None
