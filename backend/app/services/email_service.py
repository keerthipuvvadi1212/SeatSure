from email.message import EmailMessage
from html import escape
import json
import smtplib
import urllib.error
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
    Send an HTML + plain-text email via Resend HTTPS API (when RESEND_API_KEY is set)
    or configured SMTP (local testing / Mailpit / direct SMTP).
    Never fakes delivery: returns EmailDeliveryResult(delivered=False, error=...)
    when unconfigured or on failure.
    """
    resend_api_key = current_app.config.get("RESEND_API_KEY", "").strip()
    if resend_api_key:
        return _send_via_resend(to_email, subject, plain_body, html_body, resend_api_key)

    host = current_app.config.get("SMTP_HOST", "").strip()
    if not host:
        current_app.logger.warning(
            "Neither RESEND_API_KEY nor SMTP_HOST is configured; email to %s (%s) was not sent.",
            to_email,
            subject,
        )
        return EmailDeliveryResult(
            delivered=False,
            error="Email delivery is not configured yet. Configure RESEND_API_KEY and RESEND_FROM_EMAIL (production) or SMTP settings in backend/.env (or local_smtp_sink.py on 127.0.0.1:1025), restart the backend, and click Resend OTP.",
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

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"{from_name} <{from_email}>"
    msg["To"] = to_email
    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")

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
