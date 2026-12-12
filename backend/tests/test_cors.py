import pytest
from app import create_app
from app.config import PRODUCTION_FRONTEND_ORIGIN, ProductionConfig, _parse_cors_origins


@pytest.mark.unit
def test_production_cors_config_allows_exact_vercel_origin_and_strips_wildcards(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:pass@localhost:5432/seatsure")
    monkeypatch.setenv("SECRET_KEY", "prod-secret-key-value")
    monkeypatch.setenv("JWT_SECRET_KEY", "prod-jwt-secret-key-value")
    monkeypatch.delenv("CORS_ORIGINS", raising=False)

    cfg = ProductionConfig()
    assert cfg.CORS_ORIGINS == [PRODUCTION_FRONTEND_ORIGIN]

    # Even if wildcard or trailing slash is configured, wildcard is stripped and exact origin retained
    parsed = _parse_cors_origins("*, https://seat-sure-jvd6.vercel.app/", include_production=True)
    assert parsed == [PRODUCTION_FRONTEND_ORIGIN]


@pytest.mark.unit
def test_cors_preflight_and_methods_for_production_origin():
    app = create_app("testing")
    client = app.test_client()

    preflight = client.open(
        "/api/auth/login",
        method="OPTIONS",
        headers={
            "Origin": PRODUCTION_FRONTEND_ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type, Authorization",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers.get("Access-Control-Allow-Origin") == PRODUCTION_FRONTEND_ORIGIN
    assert preflight.headers.get("Access-Control-Allow-Origin") != "*"
    assert preflight.headers.get("Access-Control-Allow-Credentials") is None

    allow_methods = {
        m.strip().upper()
        for m in (preflight.headers.get("Access-Control-Allow-Methods") or "").split(",")
        if m.strip()
    }
    for required_method in ("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"):
        assert required_method in allow_methods

    allow_headers = {
        h.strip().lower()
        for h in (preflight.headers.get("Access-Control-Allow-Headers") or "").split(",")
        if h.strip()
    }
    assert "content-type" in allow_headers
    assert "authorization" in allow_headers

    confirm_preflight = client.open(
        "/api/reservations/holds/11111111-1111-1111-1111-111111111111/confirm",
        method="OPTIONS",
        headers={
            "Origin": PRODUCTION_FRONTEND_ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization, content-type, idempotency-key",
        },
    )
    assert confirm_preflight.status_code == 200
    assert confirm_preflight.headers.get("Access-Control-Allow-Origin") == PRODUCTION_FRONTEND_ORIGIN
    confirm_allow_methods = {
        m.strip().upper()
        for m in (confirm_preflight.headers.get("Access-Control-Allow-Methods") or "").split(",")
        if m.strip()
    }
    assert "POST" in confirm_allow_methods
    confirm_allow_headers = {
        h.strip().lower()
        for h in (confirm_preflight.headers.get("Access-Control-Allow-Headers") or "").split(",")
        if h.strip()
    }
    assert "content-type" in confirm_allow_headers
    assert "authorization" in confirm_allow_headers
    assert "idempotency-key" in confirm_allow_headers

    # Unlisted origin must not receive Access-Control-Allow-Origin
    blocked = client.open(
        "/api/auth/login",
        method="OPTIONS",
        headers={
            "Origin": "https://untrusted.example.com",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert blocked.headers.get("Access-Control-Allow-Origin") is None


def test_cors_headers_on_actual_login_and_protected_requests(client, register_and_login):
    _, headers = register_and_login("CORS Tester", "cors-user@example.com", role="consumer")

    login_res = client.post(
        "/api/auth/login",
        headers={"Origin": PRODUCTION_FRONTEND_ORIGIN},
        json={"email": "cors-user@example.com", "password": "StrongPass123!"},
    )
    assert login_res.status_code == 200
    assert login_res.headers.get("Access-Control-Allow-Origin") == PRODUCTION_FRONTEND_ORIGIN

    me_res = client.get(
        "/api/auth/me",
        headers={**headers, "Origin": PRODUCTION_FRONTEND_ORIGIN},
    )
    assert me_res.status_code == 200
    assert me_res.headers.get("Access-Control-Allow-Origin") == PRODUCTION_FRONTEND_ORIGIN

    unauth_res = client.get(
        "/api/auth/me",
        headers={"Origin": PRODUCTION_FRONTEND_ORIGIN},
    )
    assert unauth_res.status_code == 401
    assert unauth_res.headers.get("Access-Control-Allow-Origin") == PRODUCTION_FRONTEND_ORIGIN
