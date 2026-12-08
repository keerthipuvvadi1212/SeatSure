import os
import sys
from pathlib import Path
import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import create_app  # noqa: E402
from app.models.booking import generate_reference_code  # noqa: E402
from app.models.user import canonicalize_role  # noqa: E402
from app.utils.errors import AppError  # noqa: E402
from app.utils.validators import (  # noqa: E402
    parse_iso_datetime,
    parse_positive_int,
    parse_uuid,
    require_non_empty_string,
    validate_email,
)


@pytest.mark.unit
def test_parse_positive_int_validation():
    assert parse_positive_int(1) == 1
    assert parse_positive_int(25) == 25

    for invalid in (0, -1, -100, True, False, "5", 2.5, None):
        with pytest.raises(AppError):
            parse_positive_int(invalid)


@pytest.mark.unit
def test_validate_email_and_strings():
    assert validate_email("  Alice@Example.COM ") == "alice@example.com"
    for bad_email in ("", "invalid", "a@b", "@domain.com"):
        with pytest.raises(AppError):
            validate_email(bad_email)

    assert require_non_empty_string("  Hello  ", "Field") == "Hello"
    with pytest.raises(AppError):
        require_non_empty_string("   ", "Field")


@pytest.mark.unit
def test_parse_uuid_and_iso_datetime():
    parsed = parse_uuid("12345678-1234-5678-1234-567812345678")
    assert str(parsed) == "12345678-1234-5678-1234-567812345678"
    with pytest.raises(AppError):
        parse_uuid("not-a-uuid")

    dt = parse_iso_datetime("2027-05-01T18:30:00Z")
    assert dt.tzinfo is not None
    assert dt.utcoffset().total_seconds() == 0


@pytest.mark.unit
def test_generate_reference_code_and_role_canonicalization():
    code = generate_reference_code()
    assert code.startswith("SS-")
    assert len(code) == 11

    assert canonicalize_role("user") == "consumer"
    assert canonicalize_role("consumer") == "consumer"
    assert canonicalize_role("organizer") == "provider"
    assert canonicalize_role("provider") == "provider"
    assert canonicalize_role("admin") == "admin"


@pytest.mark.unit
def test_health_and_unauthenticated_multi_domain_routes_without_db():
    os.environ["FLASK_ENV"] = "testing"
    app = create_app("testing")
    client = app.test_client()

    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.get_json()["data"]["status"] == "healthy"

    for method, path in [
        ("GET", "/api/auth/me"),
        ("POST", "/api/events"),
        ("GET", "/api/holds"),
        ("GET", "/api/bookings/my"),
        ("GET", "/api/organizer/dashboard"),
        ("POST", "/api/resources"),
        ("GET", "/api/reservations/holds"),
        ("GET", "/api/reservations/my"),
        ("GET", "/api/provider/dashboard"),
        ("GET", "/api/admin/overview"),
        ("GET", "/api/admin/reconciliation"),
    ]:
        res = client.open(path, method=method)
        assert res.status_code == 401
