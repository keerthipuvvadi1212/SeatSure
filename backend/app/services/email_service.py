import base64
from email.message import EmailMessage
from html import escape
import json
import smtplib
import urllib.error
import urllib.parse
import urllib.request
from flask import current_app


class EmailDeliveryResult:
    def __init__(self, delivered: bool, error: str | None = None):
        self.delivered = delivered
        self.error = error


def _format_from_header(from_email: str, from_name: str) -> str:
    cleaned = from_email.strip()
    if "<" in cleaned and ">" in cleaned:
        return cleaned
    return f"{from_name} <{cleaned}>" if from_name else cleaned


def _build_mime_message(
    to_email: str,
    from_header: str,
    subject: str,
    plain_body: str,
    html_body: str,
) -> EmailMessage:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = from_header
    msg["To"] = to_email
    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")
    return msg


def _is_placeholder(value: str) -> bool:
    lowered = (value or "").strip().lower()
    if not lowered:
        return False
    return (
        lowered.startswith(("re_your", "your_", "your-", "your.", "replace"))
        or "placeholder" in lowered
    )


def _extract_http_error_detail(exc: urllib.error.HTTPError) -> str:
    detail = exc.reason or f"HTTP {exc.code}"
    try:
        raw_body = exc.read().decode("utf-8", errors="replace")
        parsed = json.loads(raw_body)
        if isinstance(parsed, dict):
            if isinstance(parsed.get("error"), dict) and parsed["error"].get("message"):
                detail = str(parsed["error"]["message"])
            elif parsed.get("error_description"):
                detail = str(parsed["error_description"])
            elif parsed.get("message"):
                detail = str(parsed["message"])
            elif parsed.get("error"):
                detail = str(parsed["error"])
    except Exception:
        pass
    return detail


def _fetch_gmail_access_token(
    client_id: str,
    client_secret: str,
    refresh_token: str,
    token_url: str,
    timeout: int,
) -> tuple[str | None, str | None]:
    form_data = urllib.parse.urlencode(
        {
            "client_id": client_id,
            "client_secret": client_secret,
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        token_url,
        data=form_data,
        method="POST",
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json",
            "User-Agent": "SeatSure-Backend/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        access_token = str((payload or {}).get("access_token", "")).strip()
        if not access_token:
            return None, "Gmail OAuth token response did not include an access_token."
        return access_token, None
    except urllib.error.HTTPError as exc:
        detail = _extract_http_error_detail(exc)
        current_app.logger.error("Gmail OAuth token refresh failed (%s): %s", exc.code, detail)
        return None, f"Gmail OAuth token refresh failed ({exc.code}): {detail}"
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        current_app.logger.error("Gmail OAuth token refresh error: %s", exc)
        return None, f"Gmail OAuth token connection error: {exc}"


def _send_via_gmail_api(to_email: str, subject: str, plain_body: str, html_body: str) -> EmailDeliveryResult:
    """Send an email over Google's Gmail API HTTPS endpoint using OAuth 2.0 refresh token."""
    client_id = current_app.config.get("GMAIL_CLIENT_ID", "").strip()
    client_secret = current_app.config.get("GMAIL_CLIENT_SECRET", "").strip()
    refresh_token = current_app.config.get("GMAIL_REFRESH_TOKEN", "").strip()
    sender_email = current_app.config.get("GMAIL_SENDER_EMAIL", "").strip()

    if not all([client_id, client_secret, refresh_token, sender_email]):
        return EmailDeliveryResult(
            delivered=False,
            error="Gmail API credentials are incomplete. Set GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, and GMAIL_SENDER_EMAIL.",
        )

    if any(_is_placeholder(v) for v in (client_id, client_secret, refresh_token, sender_email)):
        return EmailDeliveryResult(
            delivered=False,
            error="Placeholder Gmail OAuth credentials are configured. Set real GMAIL_* environment variables.",
        )

    timeout = int(current_app.config.get("SMTP_TIMEOUT_SECONDS", 10))
    token_url = (current_app.config.get("GMAIL_TOKEN_URL") or "https://oauth2.googleapis.com/token").strip()
    send_url = (
        current_app.config.get("GMAIL_API_SEND_URL")
        or "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
    ).strip()

    access_token, token_err = _fetch_gmail_access_token(
        client_id, client_secret, refresh_token, token_url, timeout
    )
    if not access_token:
        return EmailDeliveryResult(delivered=False, error=token_err)

    from_name = current_app.config.get("SMTP_FROM_NAME", "SeatSure Platform").strip() or "SeatSure Platform"
    mime_msg = _build_mime_message(
        to_email=to_email,
        from_header=_format_from_header(sender_email, from_name),
        subject=subject,
        plain_body=plain_body,
        html_body=html_body,
    )
    raw_b64 = base64.urlsafe_b64encode(mime_msg.as_bytes()).decode("ascii")
    payload = json.dumps({"raw": raw_b64}).encode("utf-8")

    req = urllib.request.Request(
        send_url,
        data=payload,
        method="POST",
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "SeatSure-Backend/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = getattr(resp, "status", 200)
            if 200 <= status < 300:
                return EmailDeliveryResult(delivered=True)
            current_app.logger.error("Gmail API returned unexpected status %s for %s", status, to_email)
            return EmailDeliveryResult(
                delivered=False,
                error=f"Gmail API returned unexpected HTTP {status}.",
            )
    except urllib.error.HTTPError as exc:
        detail = _extract_http_error_detail(exc)
        current_app.logger.error("Gmail API rejected email to %s (%s): %s", to_email, exc.code, detail)
        return EmailDeliveryResult(
            delivered=False,
            error=f"Gmail API rejected email delivery ({exc.code}): {detail}",
        )
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        current_app.logger.error("Gmail API delivery failed for %s: %s", to_email, exc)
        return EmailDeliveryResult(
            delivered=False,
            error=f"Gmail API connection error: {exc}",
        )


def _send_via_resend(
    to_email: str,
    subject: str,
    plain_body: str,
    html_body: str,
    api_key: str,
) -> EmailDeliveryResult:
    """Send an email over Resend HTTPS API without touching SMTP ports."""
    lowered_key = api_key.lower()
    if (
        lowered_key.startswith(("re_your", "your_", "your-", "replace"))
        or "placeholder" in lowered_key
    ):
        return EmailDeliveryResult(
            delivered=False,
            error="Placeholder RESEND_API_KEY is configured. Set your real Resend API key and restart the backend.",
        )

    from_email = current_app.config.get("RESEND_FROM_EMAIL", "").strip()
    if not from_email:
        smtp_from = current_app.config.get("SMTP_FROM_EMAIL", "").strip()
        if smtp_from and not smtp_from.endswith(".local"):
            from_email = smtp_from

    if not from_email or from_email.lower().startswith(("your_", "your-", "your.")):
        return EmailDeliveryResult(
            delivered=False,
            error="RESEND_FROM_EMAIL is not configured. Set a verified sender email (or onboarding@resend.dev for Resend testing).",
        )

    from_name = current_app.config.get("SMTP_FROM_NAME", "SeatSure Platform").strip() or "SeatSure Platform"
    api_url = (current_app.config.get("RESEND_API_URL") or "https://api.resend.com/emails").strip()
    timeout = int(current_app.config.get("SMTP_TIMEOUT_SECONDS", 10))

    payload = json.dumps(
        {
            "from": _format_from_header(from_email, from_name),
            "to": [to_email],
            "subject": subject,
            "html": html_body,
            "text": plain_body,
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        api_url,
        data=payload,
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "SeatSure-Backend/1.0",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = getattr(resp, "status", 200)
            if 200 <= status < 300:
                return EmailDeliveryResult(delivered=True)
            current_app.logger.error("Resend API returned unexpected status %s for %s", status, to_email)
            return EmailDeliveryResult(
                delivered=False,
                error=f"Resend email API returned HTTP {status}.",
            )
    except urllib.error.HTTPError as exc:
        detail = exc.reason or f"HTTP {exc.code}"
        try:
            raw_body = exc.read().decode("utf-8", errors="replace")
            parsed = json.loads(raw_body)
            if isinstance(parsed, dict) and parsed.get("message"):
                detail = str(parsed["message"])
        except Exception:
            pass
        current_app.logger.error("Resend API rejected email to %s (%s): %s", to_email, exc.code, detail)
        return EmailDeliveryResult(
            delivered=False,
            error=f"Resend API rejected email delivery ({exc.code}): {detail}",
        )
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        current_app.logger.error("Resend API delivery failed for %s: %s", to_email, exc)
        return EmailDeliveryResult(
            delivered=False,
            error=f"Resend API connection error: {exc}",
        )


def _send_email_message(to_email: str, subject: str, plain_body: str, html_body: str) -> EmailDeliveryResult:
    """
    Send an HTML + plain-text email via:
    1. Gmail API HTTPS (`GMAIL_*` OAuth credentials),
    2. Resend HTTPS API (`RESEND_API_KEY`), or
    3. Configured SMTP (`SMTP_HOST` / Mailpit / `local_smtp_sink.py`).
    Never fakes delivery: returns EmailDeliveryResult(delivered=False, error=...)
    when unconfigured or on failure.
    """
    gmail_configured = any(
        current_app.config.get(key, "").strip()
        for key in ("GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN", "GMAIL_SENDER_EMAIL")
    )
    if gmail_configured:
        return _send_via_gmail_api(to_email, subject, plain_body, html_body)

    resend_api_key = current_app.config.get("RESEND_API_KEY", "").strip()
    if resend_api_key:
        return _send_via_resend(to_email, subject, plain_body, html_body, resend_api_key)

    host = current_app.config.get("SMTP_HOST", "").strip()
    if not host:
        current_app.logger.warning(
            "No email transport (Gmail API, Resend API, or SMTP_HOST) is configured; email to %s (%s) was not sent.",
            to_email,
            subject,
        )
        return EmailDeliveryResult(
            delivered=False,
            error="Email delivery is not configured yet. Configure Gmail API (GMAIL_*), Resend API (RESEND_API_KEY), or SMTP settings in backend/.env (or local_smtp_sink.py on 127.0.0.1:1025), restart the backend, and click Resend OTP.",
        )

    port = int(current_app.config.get("SMTP_PORT", 587))
    username = current_app.config.get("SMTP_USER", "").strip()
    raw_password = current_app.config.get("SMTP_PASSWORD", "")
    password = raw_password.strip()
    if "gmail" in host.lower():
        password = password.replace(" ", "")

    if (
        username.lower().startswith(("your_", "your-", "your."))
        or password.lower() in {"abcdefghijklmnop", "your-16-char-app-password", "your_16_char_app_password", "your_google_app_password"}
        or (len(password) >= 8 and set(password.lower()) == {"x"})
    ):
        return EmailDeliveryResult(
            delivered=False,
            error="Placeholder SMTP credentials are still set in backend/.env. Replace SMTP_USER and SMTP_PASSWORD with your actual Gmail address and 16-character Google App Password, save backend/.env, and restart run.py.",
        )

    from_email = current_app.config.get("SMTP_FROM_EMAIL", "no-reply@seatsure.local").strip()
    if (not from_email or from_email.endswith(".local")) and "@" in username:
        from_email = username
    from_name = current_app.config.get("SMTP_FROM_NAME", "SeatSure Platform").strip()
    use_tls = bool(current_app.config.get("SMTP_USE_TLS", True))
    use_ssl = bool(current_app.config.get("SMTP_USE_SSL", False)) or port == 465
    timeout = int(current_app.config.get("SMTP_TIMEOUT_SECONDS", 10))

    msg = _build_mime_message(
        to_email=to_email,
        from_header=f"{from_name} <{from_email}>",
        subject=subject,
        plain_body=plain_body,
        html_body=html_body,
    )

    try:
        if use_ssl:
            with smtplib.SMTP_SSL(host, port, timeout=timeout) as server:
                if username and password:
                    server.login(username, password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=timeout) as server:
                server.ehlo()
                if use_tls:
                    server.starttls()
                    server.ehlo()
                if username and password:
                    server.login(username, password)
                server.send_message(msg)
        return EmailDeliveryResult(delivered=True)
    except smtplib.SMTPAuthenticationError as exc:
        current_app.logger.error("SMTP authentication failed for %s: %s", to_email, exc)
        return EmailDeliveryResult(
            delivered=False,
            error="SMTP authentication rejected by mail server (535). Check your sender email and 16-character App Password in backend/.env.",
        )
    except smtplib.SMTPServerDisconnected as exc:
        current_app.logger.error("SMTP server disconnected while sending to %s: %s", to_email, exc)
        return EmailDeliveryResult(
            delivered=False,
            error="Mail server closed the connection during SMTP login/handshake. Verify your Gmail address, 16-character App Password, and port/TLS settings in backend/.env, then restart run.py.",
        )
    except (smtplib.SMTPException, OSError) as exc:
        current_app.logger.error("SMTP delivery failed to %s: %s", to_email, exc)
        return EmailDeliveryResult(delivered=False, error=str(exc))


def _render_email_shell(title: str, preheader: str, body_html: str) -> str:
    return f"""<!doctype html>
<html>
  <body style="margin:0;padding:0;background-color:#EEF2FF;font-family:Inter,Segoe UI,Arial,sans-serif;color:#0F172A;">
    <div style="display:none;max-height:0;overflow:hidden;">{escape(preheader)}</div>
    <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;box-shadow:0 12px 30px rgba(15,23,42,0.08);">
            <tr>
              <td style="background:linear-gradient(135deg,#0F172A 0%,#312E81 55%,#4F46E5 100%);padding:24px 32px;color:#FFFFFF;">
                <div style="font-size:20px;font-weight:800;letter-spacing:-0.02em;">SeatSure</div>
                <div style="font-size:12px;color:#C7D2FE;margin-top:4px;">Universal Multi-Domain Resource Reservation Platform</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px;">
                <h2 style="margin:0 0 12px 0;font-size:20px;color:#0F172A;">{escape(title)}</h2>
                {body_html}
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px;background:#F8FAFC;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B;">
                This is an automated security notification from SeatSure. If you did not request this action, please ignore this email.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>"""


def send_verification_otp_email(to_email: str, full_name: str, otp_code: str, expires_minutes: int = 5) -> EmailDeliveryResult:
    safe_name = escape(full_name)
    safe_otp = escape(otp_code)
    plain = (
        f"Hello {full_name},\n\n"
        f"Your SeatSure verification code is: {otp_code}\n"
        f"This code expires in {expires_minutes} minutes.\n\n"
        "If you did not create an account, you can ignore this message."
    )
    html = _render_email_shell(
        "Verify your email address",
        f"Your SeatSure OTP code is {otp_code}",
        f"""
        <p style="font-size:14px;line-height:1.6;color:#334155;">Hello <strong>{safe_name}</strong>,</p>
        <p style="font-size:14px;line-height:1.6;color:#334155;">
          Use the 6-digit verification code below to activate your SeatSure account. It expires in <strong>{expires_minutes} minutes</strong>.
        </p>
        <div style="margin:24px 0;padding:18px;border-radius:12px;background:#EEF2FF;border:1px solid #C7D2FE;text-align:center;">
          <span style="font-family:monospace;font-size:32px;font-weight:800;letter-spacing:8px;color:#312E81;">{safe_otp}</span>
        </div>
        <p style="font-size:12px;color:#64748B;">Never share this code with anyone.</p>
        """,
    )
    return _send_email_message(to_email, "SeatSure – Your 6-Digit Email Verification Code", plain, html)


def send_password_reset_email(to_email: str, full_name: str, reset_url: str, expires_minutes: int = 15) -> EmailDeliveryResult:
    safe_name = escape(full_name)
    safe_url = escape(reset_url)
    plain = (
        f"Hello {full_name},\n\n"
        f"We received a request to reset your SeatSure password.\n"
        f"Reset link (expires in {expires_minutes} minutes): {reset_url}\n\n"
        "If you did not request a password reset, ignore this email."
    )
    html = _render_email_shell(
        "Reset your SeatSure password",
        "Password reset instructions (valid for 15 minutes)",
        f"""
        <p style="font-size:14px;line-height:1.6;color:#334155;">Hello <strong>{safe_name}</strong>,</p>
        <p style="font-size:14px;line-height:1.6;color:#334155;">
          Click the button below to choose a new password. This single-use link expires in <strong>{expires_minutes} minutes</strong>.
        </p>
        <div style="margin:24px 0;text-align:center;">
          <a href="{safe_url}" style="display:inline-block;padding:12px 24px;background:#4F46E5;color:#FFFFFF;text-decoration:none;border-radius:10px;font-weight:700;font-size:14px;">Reset Password</a>
        </div>
        <p style="font-size:12px;color:#64748B;word-break:break-all;">Or copy this link: {safe_url}</p>
        """,
    )
    return _send_email_message(to_email, "SeatSure – Password Reset Request", plain, html)


def send_password_changed_email(to_email: str, full_name: str) -> EmailDeliveryResult:
    safe_name = escape(full_name)
    plain = (
        f"Hello {full_name},\n\n"
        "Your SeatSure account password was just changed.\n"
        "If you did not make this change, contact support immediately."
    )
    html = _render_email_shell(
        "Your password was changed",
        "SeatSure security confirmation",
        f"""
        <p style="font-size:14px;line-height:1.6;color:#334155;">Hello <strong>{safe_name}</strong>,</p>
        <p style="font-size:14px;line-height:1.6;color:#334155;">
          This email confirms that your SeatSure account password was successfully updated.
        </p>
        <p style="font-size:13px;color:#475569;">You can now sign in with your new credentials.</p>
        """,
    )
    return _send_email_message(to_email, "SeatSure – Password Changed Confirmation", plain, html)
