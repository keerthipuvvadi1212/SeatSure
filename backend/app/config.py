import os
from datetime import timedelta


PRODUCTION_FRONTEND_ORIGIN = "https://seat-sure-jvd6.vercel.app"
DEFAULT_DEV_CORS_ORIGINS = f"http://localhost:5173,{PRODUCTION_FRONTEND_ORIGIN}"


def _parse_cors_origins(raw: str | None, *, include_production: bool = True) -> list[str]:
    """Parse comma-separated CORS origins, rejecting wildcards and trailing slashes."""
    origins: list[str] = []
    if raw:
        for item in raw.split(","):
            cleaned = item.strip().rstrip("/")
            if cleaned and cleaned != "*" and cleaned not in origins:
                origins.append(cleaned)
    if include_production and PRODUCTION_FRONTEND_ORIGIN not in origins:
        origins.append(PRODUCTION_FRONTEND_ORIGIN)
    return origins


def resolve_frontend_base_url(raw: str | None, *, is_production: bool = False) -> str:
    """Resolve frontend base URL, refusing empty or localhost fallbacks in production."""
    cleaned = (raw or "").strip().rstrip("/")
    is_local = cleaned.lower().startswith(
        ("http://localhost", "https://localhost", "http://127.0.0.1", "https://127.0.0.1")
    )
    if is_production or os.getenv("RENDER", "").strip().lower() == "true":
        if not cleaned or is_local:
            return PRODUCTION_FRONTEND_ORIGIN
        return cleaned
    return cleaned or "http://localhost:5173"


def _normalize_database_url(url: str | None) -> str | None:
    """Normalize postgres:// URLs from PaaS providers (e.g., Render) to psycopg3 driver."""
    if not url:
        return url
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+psycopg://", 1)
    if url.startswith("postgresql://") and "+psycopg" not in url:
        return url.replace("postgresql://", "postgresql+psycopg://", 1)
    return url


class BaseConfig:
    SECRET_KEY = os.getenv("SECRET_KEY", "dev-insecure-secret-change-me")
    JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "dev-insecure-jwt-secret-change-me")
    SQLALCHEMY_DATABASE_URI = _normalize_database_url(
        os.getenv("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/seatsure")
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,
        "pool_size": int(os.getenv("DB_POOL_SIZE", "15")),
        "max_overflow": int(os.getenv("DB_MAX_OVERFLOW", "30")),
    }
    JWT_ACCESS_TOKEN_EXPIRES = timedelta(
        seconds=int(os.getenv("JWT_ACCESS_TOKEN_EXPIRES_SECONDS", "86400"))
    )
    JWT_TOKEN_LOCATION = ["headers"]
    HOLD_TTL_SECONDS = int(os.getenv("HOLD_TTL_SECONDS", "120"))
    SWEEPER_INTERVAL_SECONDS = int(os.getenv("SWEEPER_INTERVAL_SECONDS", "10"))
    ENABLE_SWEEPER = os.getenv("ENABLE_SWEEPER", "true").lower() == "true"
    CORS_ORIGINS = _parse_cors_origins(os.getenv("CORS_ORIGINS", DEFAULT_DEV_CORS_ORIGINS))
    FRONTEND_BASE_URL = resolve_frontend_base_url(
        os.getenv("FRONTEND_BASE_URL"),
        is_production=os.getenv("FLASK_ENV", "").strip().lower() == "production",
    )
    RATELIMIT_ENABLED = os.getenv("RATELIMIT_ENABLED", "true").lower() == "true"
    RATELIMIT_STORAGE_URI = os.getenv("RATELIMIT_STORAGE_URI", "memory://")

    # Email / Gmail API (HTTPS), Resend API (HTTPS) & SMTP Settings
    GMAIL_CLIENT_ID = os.getenv("GMAIL_CLIENT_ID", "").strip()
    GMAIL_CLIENT_SECRET = os.getenv("GMAIL_CLIENT_SECRET", "").strip()
    GMAIL_REFRESH_TOKEN = os.getenv("GMAIL_REFRESH_TOKEN", "").strip()
    GMAIL_SENDER_EMAIL = os.getenv("GMAIL_SENDER_EMAIL", "").strip()
    GMAIL_TOKEN_URL = os.getenv("GMAIL_TOKEN_URL", "https://oauth2.googleapis.com/token").strip()
    GMAIL_API_SEND_URL = os.getenv(
        "GMAIL_API_SEND_URL",
        "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    ).strip()
    RESEND_API_KEY = os.getenv("RESEND_API_KEY", "").strip()
    RESEND_FROM_EMAIL = os.getenv("RESEND_FROM_EMAIL", "").strip()
    RESEND_API_URL = os.getenv("RESEND_API_URL", "https://api.resend.com/emails").strip()
    SMTP_HOST = os.getenv("SMTP_HOST", "").strip()
    SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
    SMTP_USER = os.getenv("SMTP_USER", "").strip()
    SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
    SMTP_FROM_EMAIL = os.getenv("SMTP_FROM_EMAIL", "no-reply@seatsure.local").strip()
    SMTP_FROM_NAME = os.getenv("SMTP_FROM_NAME", "SeatSure Platform").strip()
    SMTP_USE_TLS = os.getenv("SMTP_USE_TLS", "true").lower() == "true"
    SMTP_USE_SSL = os.getenv("SMTP_USE_SSL", "false").lower() == "true"
    SMTP_TIMEOUT_SECONDS = int(os.getenv("SMTP_TIMEOUT_SECONDS", "10"))
    EMAIL_OTP_EXPIRES_SECONDS = int(os.getenv("EMAIL_OTP_EXPIRES_SECONDS", "300"))
    EMAIL_OTP_RESEND_COOLDOWN_SECONDS = int(os.getenv("EMAIL_OTP_RESEND_COOLDOWN_SECONDS", "60"))
    PASSWORD_RESET_EXPIRES_SECONDS = int(os.getenv("PASSWORD_RESET_EXPIRES_SECONDS", "900"))
    REQUIRE_EMAIL_VERIFICATION = os.getenv("REQUIRE_EMAIL_VERIFICATION", "true").lower() == "true"

    DEBUG = False
    TESTING = False


class DevelopmentConfig(BaseConfig):
    DEBUG = True


class TestingConfig(BaseConfig):
    TESTING = True
    DEBUG = False
    SQLALCHEMY_DATABASE_URI = _normalize_database_url(
        os.getenv(
            "TEST_DATABASE_URL",
            os.getenv("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/seatsure_test"),
        )
    )
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,
        "pool_size": 25,
        "max_overflow": 50,
    }
    ENABLE_SWEEPER = False
    RATELIMIT_ENABLED = False
    GMAIL_CLIENT_ID = ""
    GMAIL_CLIENT_SECRET = ""
    GMAIL_REFRESH_TOKEN = ""
    GMAIL_SENDER_EMAIL = ""
    RESEND_API_KEY = ""
    RESEND_FROM_EMAIL = ""
    SMTP_HOST = ""
    SMTP_USER = ""
    SMTP_PASSWORD = ""


class ProductionConfig(BaseConfig):
    DEBUG = False
    TESTING = False

    def __init__(self):
        if not os.getenv("DATABASE_URL"):
            raise RuntimeError("DATABASE_URL must be set in production")
        if self.SECRET_KEY.startswith("dev-insecure") or self.JWT_SECRET_KEY.startswith("dev-insecure"):
            raise RuntimeError("SECRET_KEY and JWT_SECRET_KEY must be configured in production")
        self.CORS_ORIGINS = _parse_cors_origins(
            os.getenv("CORS_ORIGINS", PRODUCTION_FRONTEND_ORIGIN),
            include_production=True,
        )
        self.FRONTEND_BASE_URL = resolve_frontend_base_url(
            os.getenv("FRONTEND_BASE_URL"),
            is_production=True,
        )


CONFIG_MAP = {
    "development": DevelopmentConfig,
    "testing": TestingConfig,
    "production": ProductionConfig,
}
