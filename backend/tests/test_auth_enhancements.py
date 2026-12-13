import asyncio
import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from email import policy
from email.parser import BytesParser
import io
import json
import re
import smtplib
import threading
import urllib.error
import urllib.parse
import urllib.request
from app.extensions import db
from app.models.auth_security import EmailOTP, PasswordResetToken
from app.models.user import User
from app.services.email_service import EmailDeliveryResult, send_verification_otp_email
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
    assert data["cooldown_seconds"] == 0


def test_unverified_email_re_registration_reuses_account_and_allows_retry(app, client, monkeypatch):
    # Case D: First registration attempt fails SMTP delivery -> account stays unverified & retryable
    monkeypatch.setitem(app.config, "SMTP_HOST", "")
    first = client.post(
        "/api/auth/register",
        json={"full_name": "Retry User", "email": "retry@example.com", "password": "Password123!"},
    )
    assert first.status_code == 201
    d1 = first.get_json()["data"]
    assert d1["email_sent"] is False
    assert d1["cooldown_seconds"] == 0

    with app.app_context():
        users = User.query.filter_by(email="retry@example.com").all()
        assert len(users) == 1
        assert users[0].email_verified is False

    # Case C: SMTP now succeeds, user registers again with same unverified email -> reuses existing account (no 409)
    captured = {}

    def fake_send_otp(to_email, full_name, otp_code, expires_minutes=5):
        captured["otp_retry"] = otp_code
        return EmailDeliveryResult(delivered=True)

    monkeypatch.setattr("app.services.auth_service.send_verification_otp_email", fake_send_otp)

    second = client.post(
        "/api/auth/register",
        json={"full_name": "Retry User Updated", "email": "retry@example.com", "password": "NewPassword123!"},
    )
    assert second.status_code == 200
    d2 = second.get_json()["data"]
    assert d2["resumed_unverified"] is True
    assert d2["email_sent"] is True

    with app.app_context():
        users = User.query.filter_by(email="retry@example.com").all()
        assert len(users) == 1
        assert users[0].full_name == "Retry User Updated"

    # Re-registering AGAIN immediately within 60s cooldown returns cooldown notice instead of 409 or sending duplicate
    third = client.post(
        "/api/auth/register",
        json={"full_name": "Retry User Updated", "email": "retry@example.com", "password": "NewPassword123!"},
    )
    assert third.status_code == 200
    d3 = third.get_json()["data"]
    assert d3["cooldown_active"] is True
    assert d3["email_sent"] is False

    # Verify with OTP, then Case B: trying to register verified email returns 409 "Please log in."
    ver = client.post(
        "/api/auth/verify-email",
        json={"email": "retry@example.com", "otp": captured["otp_retry"]},
    )
    assert ver.status_code == 200

    verified_dup = client.post(
        "/api/auth/register",
        json={"full_name": "Dup", "email": "retry@example.com", "password": "Password123!"},
    )
    assert verified_dup.status_code == 409
    assert "log in" in verified_dup.get_json()["message"].lower()


def test_old_otp_invalidated_when_new_otp_issued(app, client, monkeypatch):
    otps = []

    def fake_send(to_email, full_name, otp_code, expires_minutes=5):
        otps.append(otp_code)
        return EmailDeliveryResult(delivered=True)

    monkeypatch.setattr("app.services.auth_service.send_verification_otp_email", fake_send)

    client.post(
        "/api/auth/register",
        json={"full_name": "Otp Swap", "email": "swap@example.com", "password": "Password123!"},
    )
    assert len(otps) == 1

    with app.app_context():
        u = User.query.filter_by(email="swap@example.com").first()
        row = EmailOTP.query.filter_by(user_id=u.id, consumed_at=None).first()
        row.last_sent_at = utcnow() - timedelta(seconds=90)
        db.session.commit()

    resend = client.post("/api/auth/resend-otp", json={"email": "swap@example.com"})
    assert resend.status_code == 200
    assert len(otps) == 2

    # First OTP is now invalidated
    old_try = client.post("/api/auth/verify-email", json={"email": "swap@example.com", "otp": otps[0]})
    assert old_try.status_code == 400

    # Latest OTP verifies cleanly
    new_try = client.post("/api/auth/verify-email", json={"email": "swap@example.com", "otp": otps[1]})
    assert new_try.status_code == 200


def test_concurrent_registration_and_concurrent_resend_safe(app, client, monkeypatch):
    sent_count = 0

    def fake_send(to_email, full_name, otp_code, expires_minutes=5):
        nonlocal sent_count
        sent_count += 1
        return EmailDeliveryResult(delivered=True)

    monkeypatch.setattr("app.services.auth_service.send_verification_otp_email", fake_send)

    def _register_worker():
        c = app.test_client()
        return c.post(
            "/api/auth/register",
            json={"full_name": "Race User", "email": "race-reg@example.com", "password": "Password123!"},
        ).status_code

    with ThreadPoolExecutor(max_workers=6) as pool:
        statuses = list(pool.map(lambda _: _register_worker(), range(6)))

    assert all(s in (200, 201) for s in statuses)
    with app.app_context():
        assert User.query.filter_by(email="race-reg@example.com").count() == 1
        u = User.query.filter_by(email="race-reg@example.com").first()
        row = EmailOTP.query.filter_by(user_id=u.id).order_by(EmailOTP.created_at.desc()).first()
        row.last_sent_at = utcnow() - timedelta(seconds=90)
        db.session.commit()

    # Concurrent resend after cooldown: exactly 1 succeeds (200), rest hit 429 cooldown
    def _resend_worker():
        c = app.test_client()
        return c.post("/api/auth/resend-otp", json={"email": "race-reg@example.com"}).status_code

    with ThreadPoolExecutor(max_workers=5) as pool:
        resend_statuses = list(pool.map(lambda _: _resend_worker(), range(5)))

    assert resend_statuses.count(200) == 1
    assert resend_statuses.count(429) == 4


def test_actual_wire_smtp_delivery_to_mailpit_protocol_server(app, client, monkeypatch):
    """
    Actual SMTP wire-protocol delivery test (NO mocking of smtplib or email_service):
    starts a real asyncio TCP SMTP server implementing Mailpit's unencrypted SMTP flow
    on an ephemeral localhost port and verifies real OTP delivery during registration.
    """
    import local_smtp_sink

    received_raw = []
    ready = threading.Event()
    port_holder = {}
    loop_holder = {}

    async def capture_client(reader, writer):
        # Capture raw MIME bytes while replying using SMTP protocol
        writer.write(b"220 localhost Test Mailpit SMTP Ready\r\n")
        await writer.drain()
        in_data = False
        buf = []
        while True:
            line = await reader.readline()
            if not line:
                break
            if in_data:
                if line in (b".\r\n", b".\n"):
                    in_data = False
                    received_raw.append(b"".join(buf).decode("utf-8", errors="replace"))
                    buf.clear()
                    writer.write(b"250 OK\r\n")
                    await writer.drain()
                else:
                    buf.append(line[1:] if line.startswith(b"..") else line)
                continue
            cmd = line.decode("utf-8", errors="replace").strip().upper()
            if cmd.startswith("EHLO"):
                writer.write(b"250-localhost\r\n250 SIZE 10485760\r\n")
            elif cmd == "DATA":
                in_data = True
                writer.write(b"354 End data\r\n")
            elif cmd == "QUIT":
                writer.write(b"221 Bye\r\n")
                await writer.drain()
                break
            else:
                writer.write(b"250 OK\r\n")
            await writer.drain()
        writer.close()

    def _run_server():
        async def _serve():
            srv = await asyncio.start_server(capture_client, "127.0.0.1", 0)
            port_holder["port"] = srv.sockets[0].getsockname()[1]
            loop_holder["loop"] = asyncio.get_running_loop()
            loop_holder["server"] = srv
            ready.set()
            try:
                await srv.serve_forever()
            except asyncio.CancelledError:
                pass

        asyncio.run(_serve())

    t = threading.Thread(target=_run_server, daemon=True)
    t.start()
    assert ready.wait(timeout=5)
    assert local_smtp_sink is not None

    try:
        monkeypatch.setitem(app.config, "SMTP_HOST", "127.0.0.1")
        monkeypatch.setitem(app.config, "SMTP_PORT", port_holder["port"])
        monkeypatch.setitem(app.config, "SMTP_USE_TLS", False)
        monkeypatch.setitem(app.config, "SMTP_USE_SSL", False)
        monkeypatch.setitem(app.config, "SMTP_USER", "")
        monkeypatch.setitem(app.config, "SMTP_PASSWORD", "")

        reg = client.post(
            "/api/auth/register",
            json={"full_name": "Mailpit Live", "email": "mailpit-live@example.com", "password": "Password123!"},
        )
        assert reg.status_code == 201
        data = reg.get_json()["data"]
        assert data["email_sent"] is True
        assert len(received_raw) == 1
        assert "mailpit-live@example.com" in received_raw[0]
        assert "verification code" in received_raw[0].lower()
    finally:
        loop_holder["loop"].call_soon_threadsafe(loop_holder["server"].close)


def test_gmail_config_and_smtp_auth_connection_errors(app, monkeypatch):
    # Gmail config strips spaces in App Password and normalizes .local From header
    logged_in = {}

    class FakeSMTP:
        def __init__(self, host, port, timeout=10):
            logged_in["host"] = host
            logged_in["port"] = port

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def ehlo(self):
            pass

        def starttls(self):
            logged_in["tls"] = True

        def login(self, user, pw):
            logged_in["user"] = user
            logged_in["pw"] = pw

        def send_message(self, msg):
            logged_in["from"] = msg["From"]

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    monkeypatch.setitem(app.config, "SMTP_HOST", "smtp.gmail.com")
    monkeypatch.setitem(app.config, "SMTP_PORT", 587)
    monkeypatch.setitem(app.config, "SMTP_USE_TLS", True)
    monkeypatch.setitem(app.config, "SMTP_USE_SSL", False)
    monkeypatch.setitem(app.config, "SMTP_USER", "seatsure.sender@gmail.com")
    monkeypatch.setitem(app.config, "SMTP_PASSWORD", "wxyz qrst uvmn opqr")
    monkeypatch.setitem(app.config, "SMTP_FROM_EMAIL", "no-reply@seatsure.local")
    with app.app_context():
        ok = send_verification_otp_email("u@example.com", "User", "654321", 5)
        assert ok.delivered is True
        assert logged_in["tls"] is True
        assert logged_in["pw"] == "wxyzqrstuvmnopqr"
        assert "seatsure.sender@gmail.com" in logged_in["from"]

    # Auth failure returns delivered=False cleanly without leaking password
    class AuthFailSMTP(FakeSMTP):
        def login(self, user, pw):
            raise smtplib.SMTPAuthenticationError(535, b"Username and Password not accepted")

    monkeypatch.setattr(smtplib, "SMTP", AuthFailSMTP)
    with app.app_context():
        res = send_verification_otp_email("u@example.com", "User", "654321", 5)
        assert res.delivered is False
        assert "535" in (res.error or "")
        assert "wxyzqrstuvmnopqr" not in (res.error or "")

    # Connection failure returns delivered=False cleanly
    def conn_refused(*args, **kwargs):
        raise ConnectionRefusedError("Connection refused")

    monkeypatch.setattr(smtplib, "SMTP", conn_refused)
    with app.app_context():
        res2 = send_verification_otp_email("u@example.com", "User", "654321", 5)
        assert res2.delivered is False
        assert "Connection refused" in (res2.error or "")

    # Placeholder patterns rejected safely before hitting network
    monkeypatch.setitem(app.config, "SMTP_USER", "your-real-address@gmail.com")
    monkeypatch.setitem(app.config, "SMTP_PASSWORD", "xxxx xxxx xxxx xxxx")
    with app.app_context():
        ph = send_verification_otp_email("u@example.com", "User", "654321", 5)
        assert ph.delivered is False
        assert "placeholder" in (ph.error or "").lower()


def test_resend_api_otp_and_password_reset_delivery_success(app, client, monkeypatch):
    calls = []

    class FakeResponse:
        status = 201

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return b'{"id": "re_msg_001"}'

    def fake_urlopen(req, timeout=10):
        calls.append(
            {
                "url": req.full_url,
                "method": req.get_method(),
                "auth": req.get_header("Authorization"),
                "body": json.loads(req.data.decode("utf-8")),
                "timeout": timeout,
            }
        )
        return FakeResponse()

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setitem(app.config, "RESEND_API_KEY", "re_test_secret_123456")
    monkeypatch.setitem(app.config, "RESEND_FROM_EMAIL", "onboarding@resend.dev")
    monkeypatch.setitem(app.config, "SMTP_HOST", "")

    # 1. Registration sends 6-digit OTP over Resend HTTPS API
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Resend Tester",
            "email": "resend-user@example.com",
            "password": "Password123!",
            "role": "consumer",
        },
    )
    assert reg.status_code == 201
    reg_data = reg.get_json()["data"]
    assert reg_data["verification_required"] is True
    assert reg_data["email_sent"] is True
    assert len(calls) == 1
    assert calls[0]["url"] == "https://api.resend.com/emails"
    assert calls[0]["method"] == "POST"
    assert calls[0]["auth"] == "Bearer re_test_secret_123456"
    assert calls[0]["body"]["from"] == "SeatSure Platform <onboarding@resend.dev>"
    assert calls[0]["body"]["to"] == ["resend-user@example.com"]

    otp_match = re.search(r"verification code is:\s*(\d{6})", calls[0]["body"]["text"])
    assert otp_match is not None
    otp_code = otp_match.group(1)

    verify = client.post(
        "/api/auth/verify-email",
        json={"email": "resend-user@example.com", "otp": otp_code},
    )
    assert verify.status_code == 200
    assert verify.get_json()["data"]["user"]["email_verified"] is True

    # 2. Forgot password sends reset link over Resend HTTPS API
    forgot = client.post("/api/auth/forgot-password", json={"email": "resend-user@example.com"})
    assert forgot.status_code == 200
    assert forgot.get_json()["data"]["email_sent"] is True
    assert len(calls) == 2
    token_match = re.search(r"/reset-password\?token=([^\s<\"']+)", calls[1]["body"]["text"])
    assert token_match is not None

    # 3. Password reset sends confirmation email over Resend HTTPS API
    reset = client.post(
        "/api/auth/reset-password",
        json={"token": token_match.group(1), "new_password": "UpdatedPass456!"},
    )
    assert reset.status_code == 200
    assert len(calls) == 3
    assert "Password Changed" in calls[2]["body"]["subject"]


def test_resend_api_delivery_failures_do_not_verify_or_claim_sent(app, client, monkeypatch):
    def fake_http_error(req, timeout=10):
        raise urllib.error.HTTPError(
            req.full_url,
            403,
            "Forbidden",
            {},
            io.BytesIO(b'{"message":"domain not verified"}'),
        )

    monkeypatch.setattr(urllib.request, "urlopen", fake_http_error)
    monkeypatch.setitem(app.config, "RESEND_API_KEY", "re_test_secret_999")
    monkeypatch.setitem(app.config, "RESEND_FROM_EMAIL", "SeatSure <noreply@seatsure.example>")
    monkeypatch.setitem(app.config, "SMTP_HOST", "")

    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Fail User",
            "email": "resend-fail@example.com",
            "password": "Password123!",
        },
    )
    assert reg.status_code == 201
    data = reg.get_json()["data"]
    assert data["email_sent"] is False
    assert data["cooldown_seconds"] == 0
    assert "403" in (data["delivery_error"] or "")
    assert "domain not verified" in (data["delivery_error"] or "")
    assert "re_test_secret_999" not in (data["delivery_error"] or "")

    with app.app_context():
        u = User.query.filter_by(email="resend-fail@example.com").first()
        assert u is not None
        assert u.email_verified is False

    login_blocked = client.post(
        "/api/auth/login",
        json={"email": "resend-fail@example.com", "password": "Password123!"},
    )
    assert login_blocked.status_code == 403
    assert login_blocked.get_json()["code"] == "EMAIL_NOT_VERIFIED"

    # Resend OTP fails honestly on network error too
    def fake_url_error(req, timeout=10):
        raise urllib.error.URLError("TLS handshake timeout")

    monkeypatch.setattr(urllib.request, "urlopen", fake_url_error)
    resend = client.post("/api/auth/resend-otp", json={"email": "resend-fail@example.com"})
    assert resend.status_code == 502
    resend_json = resend.get_json()
    assert resend_json["details"]["email_sent"] is False
    assert "TLS handshake timeout" in resend_json["details"]["delivery_error"]

    with app.app_context():
        u = User.query.filter_by(email="resend-fail@example.com").first()
        assert u.email_verified is False

    # Missing RESEND_FROM_EMAIL and placeholder RESEND_API_KEY rejected before hitting network
    def should_not_call(*args, **kwargs):
        raise AssertionError("urlopen must not be called for invalid config")

    monkeypatch.setattr(urllib.request, "urlopen", should_not_call)
    monkeypatch.setitem(app.config, "RESEND_FROM_EMAIL", "")
    monkeypatch.setitem(app.config, "SMTP_FROM_EMAIL", "no-reply@seatsure.local")
    with app.app_context():
        missing_from = send_verification_otp_email("u@example.com", "User", "654321", 5)
        assert missing_from.delivered is False
        assert "RESEND_FROM_EMAIL" in (missing_from.error or "")

    monkeypatch.setitem(app.config, "RESEND_API_KEY", "re_your_resend_api_key")
    with app.app_context():
        placeholder_key = send_verification_otp_email("u@example.com", "User", "654321", 5)
        assert placeholder_key.delivered is False
        assert "placeholder" in (placeholder_key.error or "").lower()


def test_gmail_api_otp_and_password_reset_delivery_success(app, client, monkeypatch):
    token_requests = []
    send_requests = []

    class FakeJsonResponse:
        def __init__(self, payload: dict, status: int = 200):
            self.payload = payload
            self.status = status

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return json.dumps(self.payload).encode("utf-8")

    def fake_urlopen(req, timeout=10):
        if "oauth2.googleapis.com" in req.full_url:
            form = urllib.parse.parse_qs(req.data.decode("utf-8"))
            token_requests.append({"url": req.full_url, "form": form, "timeout": timeout})
            return FakeJsonResponse({"access_token": "ya29.fake_access_token_xyz", "expires_in": 3599})
        if "gmail.googleapis.com" in req.full_url:
            body = json.loads(req.data.decode("utf-8"))
            raw_bytes = base64.urlsafe_b64decode(body["raw"].encode("ascii"))
            parsed_msg = BytesParser(policy=policy.default).parsebytes(raw_bytes)
            send_requests.append(
                {
                    "url": req.full_url,
                    "auth": req.get_header("Authorization"),
                    "from": parsed_msg["From"],
                    "to": parsed_msg["To"],
                    "subject": parsed_msg["Subject"],
                    "plain": parsed_msg.get_body(preferencelist=("plain",)).get_content(),
                    "html": parsed_msg.get_body(preferencelist=("html",)).get_content(),
                }
            )
            return FakeJsonResponse({"id": "gmail_msg_001"})
        raise AssertionError(f"Unexpected URL: {req.full_url}")

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setitem(app.config, "GMAIL_CLIENT_ID", "test-client-id.apps.googleusercontent.com")
    monkeypatch.setitem(app.config, "GMAIL_CLIENT_SECRET", "GOCSPX-fake-client-secret")
    monkeypatch.setitem(app.config, "GMAIL_REFRESH_TOKEN", "1//0g_fake_refresh_token")
    monkeypatch.setitem(app.config, "GMAIL_SENDER_EMAIL", "seatsure.sender@gmail.com")
    monkeypatch.setitem(app.config, "RESEND_API_KEY", "")
    monkeypatch.setitem(app.config, "SMTP_HOST", "")

    # 1. Register user with non-Gmail address (e.g. Yahoo/Outlook) -> OTP sent via Gmail API HTTPS
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Gmail API User",
            "email": "yahoo.user@yahoo.com",
            "password": "Password123!",
            "role": "consumer",
        },
    )
    assert reg.status_code == 201
    reg_data = reg.get_json()["data"]
    assert reg_data["verification_required"] is True
    assert reg_data["email_sent"] is True
    assert len(token_requests) == 1
    assert token_requests[0]["form"]["grant_type"] == ["refresh_token"]
    assert len(send_requests) == 1
    assert send_requests[0]["auth"] == "Bearer ya29.fake_access_token_xyz"
    assert "seatsure.sender@gmail.com" in send_requests[0]["from"]
    assert send_requests[0]["to"] == "yahoo.user@yahoo.com"

    otp_match = re.search(r"verification code is:\s*(\d{6})", send_requests[0]["plain"])
    assert otp_match is not None

    verify = client.post(
        "/api/auth/verify-email",
        json={"email": "yahoo.user@yahoo.com", "otp": otp_match.group(1)},
    )
    assert verify.status_code == 200
    assert verify.get_json()["data"]["user"]["email_verified"] is True

    # 2. Forgot password + reset password confirmation also use Gmail API HTTPS
    forgot = client.post("/api/auth/forgot-password", json={"email": "yahoo.user@yahoo.com"})
    assert forgot.status_code == 200
    assert forgot.get_json()["data"]["email_sent"] is True
    assert len(send_requests) == 2

    token_match = re.search(r"/reset-password\?token=([^\s<\"']+)", send_requests[1]["plain"])
    assert token_match is not None

    reset = client.post(
        "/api/auth/reset-password",
        json={"token": token_match.group(1), "new_password": "ResetPass789!"},
    )
    assert reset.status_code == 200
    assert len(send_requests) == 3
    assert "Password Changed" in send_requests[2]["subject"]


def test_gmail_api_oauth_and_send_failures_never_verify_or_expose_secrets(app, client, monkeypatch):
    secret_val = "GOCSPX-super-secret-value-999"
    refresh_val = "1//0g_super_secret_refresh_999"
    access_val = "ya29.super_secret_access_999"

    def fake_invalid_grant(req, timeout=10):
        raise urllib.error.HTTPError(
            req.full_url,
            400,
            "Bad Request",
            {},
            io.BytesIO(b'{"error":"invalid_grant","error_description":"Token has been expired or revoked."}'),
        )

    monkeypatch.setattr(urllib.request, "urlopen", fake_invalid_grant)
    monkeypatch.setitem(app.config, "GMAIL_CLIENT_ID", "test-client.apps.googleusercontent.com")
    monkeypatch.setitem(app.config, "GMAIL_CLIENT_SECRET", secret_val)
    monkeypatch.setitem(app.config, "GMAIL_REFRESH_TOKEN", refresh_val)
    monkeypatch.setitem(app.config, "GMAIL_SENDER_EMAIL", "seatsure.sender@gmail.com")
    monkeypatch.setitem(app.config, "RESEND_API_KEY", "")
    monkeypatch.setitem(app.config, "SMTP_HOST", "")

    reg = client.post(
        "/api/auth/register",
        json={"full_name": "Fail Gmail", "email": "gmail-fail@outlook.com", "password": "Password123!"},
    )
    assert reg.status_code == 201
    data = reg.get_json()["data"]
    assert data["email_sent"] is False
    assert data["cooldown_seconds"] == 0
    assert "Token has been expired or revoked" in (data["delivery_error"] or "")
    assert secret_val not in (data["delivery_error"] or "")
    assert refresh_val not in (data["delivery_error"] or "")

    with app.app_context():
        u = User.query.filter_by(email="gmail-fail@outlook.com").first()
        assert u is not None
        assert u.email_verified is False

    blocked_login = client.post(
        "/api/auth/login",
        json={"email": "gmail-fail@outlook.com", "password": "Password123!"},
    )
    assert blocked_login.status_code == 403
    assert blocked_login.get_json()["code"] == "EMAIL_NOT_VERIFIED"

    # Token exchange succeeds, Gmail send endpoint returns 429 rate limit
    def fake_send_rate_limit(req, timeout=10):
        if "oauth2.googleapis.com" in req.full_url:
            class TokResp:
                def __enter__(self):
                    return self

                def __exit__(self, *args):
                    return False

                def read(self):
                    return json.dumps({"access_token": access_val}).encode("utf-8")

            return TokResp()
        raise urllib.error.HTTPError(
            req.full_url,
            429,
            "Too Many Requests",
            {},
            io.BytesIO(b'{"error":{"message":"User-rate limit exceeded."}}'),
        )

    monkeypatch.setattr(urllib.request, "urlopen", fake_send_rate_limit)
    resend = client.post("/api/auth/resend-otp", json={"email": "gmail-fail@outlook.com"})
    assert resend.status_code == 502
    resend_json = resend.get_json()
    assert resend_json["details"]["email_sent"] is False
    assert "429" in resend_json["details"]["delivery_error"]
    assert access_val not in resend_json["details"]["delivery_error"]

    # Incomplete Gmail config fails cleanly without touching SMTP or claiming success
    monkeypatch.setitem(app.config, "GMAIL_SENDER_EMAIL", "")
    with app.app_context():
        incomplete = send_verification_otp_email("u@example.com", "User", "123456", 5)
        assert incomplete.delivered is False
        assert "incomplete" in (incomplete.error or "").lower()


def test_google_oauth_client_json_parser():
    from authorize_gmail_oauth import DEFAULT_REDIRECT_URI, parse_google_oauth_client_json

    web_parsed = parse_google_oauth_client_json(
        {
            "web": {
                "client_id": "abc.apps.googleusercontent.com",
                "client_secret": "sec-123",
                "redirect_uris": ["https://example.com/cb", DEFAULT_REDIRECT_URI],
            }
        }
    )
    assert web_parsed["client_id"] == "abc.apps.googleusercontent.com"
    assert web_parsed["client_secret"] == "sec-123"
    assert web_parsed["redirect_uri"] == DEFAULT_REDIRECT_URI
    assert web_parsed["client_type"] == "web"

    installed_parsed = parse_google_oauth_client_json(
        {
            "installed": {
                "client_id": "desk.apps.googleusercontent.com",
                "client_secret": "sec-456",
                "redirect_uris": ["http://localhost"],
            }
        }
    )
    assert installed_parsed["client_id"] == "desk.apps.googleusercontent.com"
    assert installed_parsed["client_type"] == "installed"


def test_production_password_reset_url_uses_vercel_origin_never_localhost(
    app, client, register_and_login, monkeypatch
):
    from app.config import PRODUCTION_FRONTEND_ORIGIN, ProductionConfig, resolve_frontend_base_url

    # Development fallback retains localhost when not on Render/production
    monkeypatch.delenv("RENDER", raising=False)
    assert resolve_frontend_base_url(None, is_production=False) == "http://localhost:5173"
    assert resolve_frontend_base_url("http://localhost:5173/", is_production=False) == "http://localhost:5173"

    # ProductionConfig refuses empty or localhost FRONTEND_BASE_URL values
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:pass@localhost:5432/seatsure")
    monkeypatch.setenv("SECRET_KEY", "prod-secret-key-value")
    monkeypatch.setenv("JWT_SECRET_KEY", "prod-jwt-secret-key-value")

    monkeypatch.delenv("FRONTEND_BASE_URL", raising=False)
    assert ProductionConfig().FRONTEND_BASE_URL == PRODUCTION_FRONTEND_ORIGIN

    monkeypatch.setenv("FRONTEND_BASE_URL", "")
    assert ProductionConfig().FRONTEND_BASE_URL == PRODUCTION_FRONTEND_ORIGIN

    monkeypatch.setenv("FRONTEND_BASE_URL", "http://localhost:5173")
    assert ProductionConfig().FRONTEND_BASE_URL == PRODUCTION_FRONTEND_ORIGIN

    monkeypatch.setenv("FRONTEND_BASE_URL", "https://seat-sure-jvd6.vercel.app/")
    assert ProductionConfig().FRONTEND_BASE_URL == PRODUCTION_FRONTEND_ORIGIN

    # End-to-end forgot-password flow in production mode sends Vercel URL, never localhost
    register_and_login("Prod Reset User", "prod-reset@example.com", password="OldPassword123!")

    captured = {}

    def fake_send_reset(to_email, full_name, reset_url, expires_minutes=15):
        captured["email"] = to_email
        captured["reset_url"] = reset_url
        return EmailDeliveryResult(delivered=True)

    monkeypatch.setattr("app.services.auth_service.send_password_reset_email", fake_send_reset)
    monkeypatch.setitem(app.config, "TESTING", False)
    monkeypatch.setitem(app.config, "DEBUG", False)
    monkeypatch.setitem(app.config, "FRONTEND_BASE_URL", "http://localhost:5173")

    res = client.post("/api/auth/forgot-password", json={"email": "prod-reset@example.com"})
    assert res.status_code == 200
    assert captured["reset_url"].startswith(f"{PRODUCTION_FRONTEND_ORIGIN}/reset-password?token=")
    assert "localhost" not in captured["reset_url"].lower()

    # Single-use reset token still works
    token = captured["reset_url"].split("token=")[-1]
    monkeypatch.setattr(
        "app.services.auth_service.send_password_changed_email",
        lambda *a, **k: EmailDeliveryResult(delivered=True),
    )
    complete = client.post(
        "/api/auth/reset-password",
        json={"token": token, "new_password": "NewProdPassword456!"},
    )
    assert complete.status_code == 200
