"""
One-time local OAuth 2.0 authorization helper for SeatSure Gmail API (gmail.send).

Supports Google Cloud OAuth Client JSON files (`web` or `installed`) or environment
variables (`GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET`), uses PKCE (S256) + CSRF
state validation, listens once on `http://localhost:8765/oauth2/callback`, and saves
or prints the offline refresh token for Gmail API HTTPS sending.

Never commit `client_secret*.json` or `backend/.env` to Git.
"""
import argparse
import base64
import hashlib
import http.server
import json
import os
from pathlib import Path
import secrets
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from dotenv import load_dotenv

DEFAULT_REDIRECT_URI = "http://localhost:8765/oauth2/callback"
GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send"
GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"


def parse_google_oauth_client_json(raw_data: dict, default_redirect_uri: str = DEFAULT_REDIRECT_URI) -> dict:
    """Extract OAuth client credentials from downloaded Google Cloud JSON (`web` or `installed`)."""
    if not isinstance(raw_data, dict):
        raise ValueError("Invalid OAuth client JSON object")

    section = raw_data.get("web") or raw_data.get("installed")
    if not isinstance(section, dict):
        raise ValueError("OAuth client JSON must contain a 'web' or 'installed' credentials block")

    client_id = str(section.get("client_id", "")).strip()
    client_secret = str(section.get("client_secret", "")).strip()
    if not client_id or not client_secret:
        raise ValueError("OAuth client JSON is missing client_id or client_secret")

    redirect_uris = [str(u).strip() for u in (section.get("redirect_uris") or []) if str(u).strip()]
    chosen_redirect = default_redirect_uri
    if default_redirect_uri in redirect_uris:
        chosen_redirect = default_redirect_uri
    elif redirect_uris:
        localhost_uris = [u for u in redirect_uris if u.startswith(("http://localhost", "http://127.0.0.1"))]
        if localhost_uris:
            chosen_redirect = localhost_uris[0]

    return {
        "client_id": client_id,
        "client_secret": client_secret,
        "auth_uri": str(section.get("auth_uri") or GOOGLE_AUTH_URL).strip(),
        "token_uri": str(section.get("token_uri") or GOOGLE_TOKEN_URL).strip(),
        "redirect_uri": chosen_redirect,
        "client_type": "web" if "web" in raw_data else "installed",
    }


def _generate_pkce_pair() -> tuple[str, str]:
    verifier = base64.urlsafe_b64encode(secrets.token_bytes(32)).rstrip(b"=").decode("ascii")
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


def _update_dotenv_file(env_path: Path, updates: dict[str, str]) -> None:
    lines = env_path.read_text(encoding="utf-8").splitlines() if env_path.exists() else []
    seen = set()
    new_lines = []
    for line in lines:
        stripped = line.strip()
        if stripped and not stripped.startswith("#") and "=" in stripped:
            key = stripped.split("=", 1)[0].strip()
            if key in updates:
                new_lines.append(f"{key}={updates[key]}")
                seen.add(key)
                continue
        new_lines.append(line)

    for key, val in updates.items():
        if key not in seen:
            new_lines.append(f"{key}={val}")

    env_path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")


def main() -> int:
    backend_dir = Path(__file__).resolve().parent
    load_dotenv(backend_dir / ".env")

    parser = argparse.ArgumentParser(description="One-time local OAuth 2.0 setup for SeatSure Gmail API")
    parser.add_argument(
        "--client-secrets",
        type=Path,
        default=None,
        help="Path to downloaded Google Cloud OAuth Client JSON file",
    )
    parser.add_argument(
        "--sender-email",
        default=os.getenv("GMAIL_SENDER_EMAIL", "").strip(),
        help="Dedicated SeatSure Gmail sender address",
    )
    parser.add_argument(
        "--redirect-uri",
        default=None,
        help=f"Authorized OAuth redirect URI (default: {DEFAULT_REDIRECT_URI})",
    )
    parser.add_argument(
        "--write-env",
        action="store_true",
        help="Write GMAIL_* credentials directly into untracked backend/.env without printing secrets",
    )
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Do not automatically launch the system web browser",
    )
    args = parser.parse_args()

    auth_uri = GOOGLE_AUTH_URL
    token_uri = GOOGLE_TOKEN_URL
    redirect_uri = args.redirect_uri or DEFAULT_REDIRECT_URI

    if args.client_secrets is not None:
        raw_json = json.loads(args.client_secrets.read_text(encoding="utf-8"))
        parsed = parse_google_oauth_client_json(raw_json, default_redirect_uri=redirect_uri)
        client_id = parsed["client_id"]
        client_secret = parsed["client_secret"]
        auth_uri = parsed["auth_uri"]
        token_uri = parsed["token_uri"]
        if not args.redirect_uri:
            redirect_uri = parsed["redirect_uri"]
    else:
        client_id = os.getenv("GMAIL_CLIENT_ID", "").strip()
        client_secret = os.getenv("GMAIL_CLIENT_SECRET", "").strip()
        if not client_id or not client_secret:
            print(
                "ERROR: Provide --client-secrets <path-to-google-oauth.json> or set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET.",
                file=sys.stderr,
            )
            return 1

    sender_email = args.sender_email.strip()
    if not sender_email:
        sender_email = input("Enter dedicated SeatSure Gmail sender address: ").strip()
    if "@" not in sender_email:
        print("ERROR: A valid GMAIL_SENDER_EMAIL is required.", file=sys.stderr)
        return 1

    parsed_redirect = urllib.parse.urlparse(redirect_uri)
    listen_host = parsed_redirect.hostname or "127.0.0.1"
    if listen_host == "localhost":
        listen_host = "127.0.0.1"
    listen_port = parsed_redirect.port or 8765
    callback_path = parsed_redirect.path or "/oauth2/callback"

    state = secrets.token_urlsafe(24)
    code_verifier, code_challenge = _generate_pkce_pair()

    auth_query = urllib.parse.urlencode(
        {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": GMAIL_SEND_SCOPE,
            "access_type": "offline",
            "prompt": "consent",
            "include_granted_scopes": "true",
            "login_hint": sender_email,
            "state": state,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
        }
    )
    full_auth_url = f"{auth_uri}?{auth_query}"

    callback_result = {}
    done_event = threading.Event()

    class OAuthCallbackHandler(http.server.BaseHTTPRequestHandler):
        def log_message(self, format, *fmt_args):
            return

        def do_GET(self):
            req_url = urllib.parse.urlparse(self.path)
            if req_url.path != callback_path:
                self.send_response(404)
                self.end_headers()
                return

            params = urllib.parse.parse_qs(req_url.query)
            callback_result["state"] = (params.get("state") or [""])[0]
            callback_result["code"] = (params.get("code") or [""])[0]
            callback_result["error"] = (params.get("error") or [""])[0]

            ok = bool(callback_result["code"] and callback_result["state"] == state and not callback_result["error"])
            self.send_response(200 if ok else 400)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            body = (
                "<h2>SeatSure Gmail Authorization Complete</h2><p>You can close this tab and return to the terminal.</p>"
                if ok
                else "<h2>Authorization Failed</h2><p>Invalid state or missing code. Check your terminal output.</p>"
            )
            self.wfile.write(body.encode("utf-8"))
            done_event.set()

    server = http.server.HTTPServer((listen_host, listen_port), OAuthCallbackHandler)
    server_thread = threading.Thread(target=server.handle_request, daemon=True)
    server_thread.start()

    print("\n1. Authorize SeatSure's dedicated Gmail sender in Google:")
    print(f"   Callback URL: {redirect_uri}")
    print(f"   Authorization URL:\n   {full_auth_url}\n")
    if not args.no_browser:
        webbrowser.open(full_auth_url)

    print("Waiting for OAuth callback...")
    if not done_event.wait(timeout=300):
        print("ERROR: Timed out waiting for Google OAuth callback.", file=sys.stderr)
        return 1
    server.server_close()

    if callback_result.get("error"):
        print(f"ERROR: Google returned OAuth error: {callback_result['error']}", file=sys.stderr)
        return 1
    if callback_result.get("state") != state:
        print("ERROR: OAuth CSRF state mismatch; aborting.", file=sys.stderr)
        return 1

    token_payload = urllib.parse.urlencode(
        {
            "client_id": client_id,
            "client_secret": client_secret,
            "code": callback_result["code"],
            "code_verifier": code_verifier,
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code",
        }
    ).encode("utf-8")
    token_req = urllib.request.Request(
        token_uri,
        data=token_payload,
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(token_req, timeout=15) as resp:
            token_data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        print(f"ERROR: Token exchange failed ({exc.code}).", file=sys.stderr)
        return 1

    refresh_token = str(token_data.get("refresh_token", "")).strip()
    if not refresh_token:
        print(
            "ERROR: Google did not return a refresh_token. Ensure Publishing Status is configured and revoke/re-consent with prompt=consent.",
            file=sys.stderr,
        )
        return 1

    if args.write_env:
        env_path = backend_dir / ".env"
        _update_dotenv_file(
            env_path,
            {
                "GMAIL_CLIENT_ID": client_id,
                "GMAIL_CLIENT_SECRET": client_secret,
                "GMAIL_REFRESH_TOKEN": refresh_token,
                "GMAIL_SENDER_EMAIL": sender_email,
            },
        )
        print(f"Saved Gmail OAuth credentials to {env_path} (untracked).")
    else:
        print("OAuth authorization succeeded. Add these variables to Render Environment & local backend/.env:")
        print(f"GMAIL_CLIENT_ID={client_id}")
        print(f"GMAIL_CLIENT_SECRET={client_secret}")
        print(f"GMAIL_REFRESH_TOKEN={refresh_token}")
        print(f"GMAIL_SENDER_EMAIL={sender_email}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
