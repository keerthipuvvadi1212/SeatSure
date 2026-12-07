import os
import sys
from pathlib import Path
from dotenv import load_dotenv
import pytest
from sqlalchemy import text

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

load_dotenv(BACKEND_DIR / ".env")

from app import create_app  # noqa: E402
from app.extensions import db  # noqa: E402


@pytest.fixture(scope="session")
def app():
    """
    Create a Flask app configured for real PostgreSQL testing.
    Requires PostgreSQL reachable at TEST_DATABASE_URL (or DATABASE_URL).
    """
    os.environ.setdefault("FLASK_ENV", "testing")
    application = create_app("testing")

    with application.app_context():
        # Verify real PostgreSQL backend
        dialect = db.engine.dialect.name
        if dialect != "postgresql":
            pytest.fail(f"Expected postgresql test database, got {dialect!r}")

        db.create_all()
        yield application
        db.session.remove()
        db.drop_all()


@pytest.fixture(autouse=True)
def clean_database(request):
    """
    Truncate all tables before each DB-backed test so tests are isolated
    and multi-threaded concurrency tests see committed rows cleanly.
    Unit tests marked with @pytest.mark.unit skip DB connection.
    """
    if request.node.get_closest_marker("unit"):
        yield
        return

    application = request.getfixturevalue("app")
    with application.app_context():
        db.session.remove()
        db.session.execute(text("TRUNCATE TABLE bookings, holds, events, users CASCADE"))
        db.session.commit()
    yield
    with application.app_context():
        db.session.remove()


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def register_and_login(client):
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
        data = res.get_json()["data"]
        token = data["access_token"]
        return data["user"], {"Authorization": f"Bearer {token}"}

    return _helper
