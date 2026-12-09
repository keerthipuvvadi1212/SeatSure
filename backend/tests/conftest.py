import os
import sys
from pathlib import Path
from dotenv import load_dotenv
from flask_jwt_extended import create_access_token
import pytest
from sqlalchemy import text
from werkzeug.security import generate_password_hash

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

load_dotenv(BACKEND_DIR / ".env")

from app import create_app  # noqa: E402
from app.extensions import db  # noqa: E402
from app.models.user import Role, User, UserRole  # noqa: E402
from app.services.seed_service import ensure_base_seed_data  # noqa: E402


@pytest.fixture(scope="session")
def app():
    """
    Create a Flask app configured for real PostgreSQL testing.
    Requires PostgreSQL reachable at TEST_DATABASE_URL (or DATABASE_URL).
    """
    os.environ.setdefault("FLASK_ENV", "testing")
    application = create_app("testing")

    with application.app_context():
        dialect = db.engine.dialect.name
        if dialect != "postgresql":
            pytest.fail(f"Expected postgresql test database, got {dialect!r}")

        db.drop_all()
        db.create_all()
        ensure_base_seed_data()
        db.session.remove()

    yield application

    with application.app_context():
        db.session.remove()
        db.engine.dispose()
        db.drop_all()


@pytest.fixture(autouse=True)
def clean_database(request):
    """
    Truncate all user/transactional tables before each DB-backed test while
    preserving/re-seeding lookup tables (roles, domain_categories).
    """
    if request.node.get_closest_marker("unit"):
        yield
        return

    application = request.getfixturevalue("app")
    with application.app_context():
        db.session.remove()
        db.engine.dispose()
        db.session.execute(
            text(
                "TRUNCATE TABLE bookings, holds, events, audit_logs, resource_allocations, "
                "idempotency_records, reservations, resource_holds, time_slots, resource_units, "
                "resource_availability, event_details, compute_resource_details, ev_charging_details, "
                "lab_equipment_details, parking_facility_details, warehouse_dock_details, "
                "waitlist_entries, group_participants, group_reservations, notifications, "
                "maintenance_windows, email_otps, password_reset_tokens, "
                "resources, providers, user_roles, users CASCADE"
            )
        )
        db.session.commit()
        ensure_base_seed_data()
        db.session.remove()
    yield
    with application.app_context():
        db.session.remove()


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def register_and_login(app, client):
    def _helper(full_name: str, email: str, password: str = "StrongPass123!", role: str = "user"):
        res = client.post(
            "/api/auth/register",
            json={
                "full_name": full_name,
                "email": email,
                "password": password,
                "role": role,
            },
        )
        assert res.status_code == 201, res.get_json()
        with app.app_context():
            user = User.query.filter_by(email=email.strip().lower()).first()
            assert user is not None
            user.email_verified = True
            db.session.commit()

        login_res = client.post(
            "/api/auth/login",
            json={"email": email, "password": password},
        )
        assert login_res.status_code == 200, login_res.get_json()
        data = login_res.get_json()["data"]
        token = data["access_token"]
        return data["user"], {"Authorization": f"Bearer {token}"}

    return _helper


@pytest.fixture()
def create_admin_headers(app):
    def _helper(email: str = "admin@seatsure.test"):
        with app.app_context():
            ensure_base_seed_data()
            admin = User(
                full_name="Platform Admin",
                email=email,
                password_hash=generate_password_hash("AdminPass123!"),
                role="admin",
                is_active=True,
                email_verified=True,
            )
            db.session.add(admin)
            db.session.flush()
            admin_role = Role.query.filter_by(name="admin").first()
            db.session.add(UserRole(user_id=admin.id, role_id=admin_role.id))
            db.session.commit()
            token = create_access_token(
                identity=str(admin.id),
                additional_claims={"role": "admin", "canonical_role": "admin", "roles": ["admin"]},
            )
            return admin.to_dict(), {"Authorization": f"Bearer {token}"}

    return _helper
