import os
import click
from flask import Flask
from werkzeug.security import generate_password_hash
from app.config import CONFIG_MAP
from app.extensions import cors, db, jwt, limiter, migrate
from app.middleware.auth import register_jwt_handlers
from app.middleware.error_handlers import register_error_handlers
from app.routes.admin import admin_bp
from app.routes.auth import auth_bp
from app.routes.bookings import bookings_bp
from app.routes.domains import domains_bp
from app.routes.events import events_bp
from app.routes.holds import holds_bp
from app.routes.innovations import innovations_bp
from app.routes.organizer import organizer_bp
from app.routes.provider import provider_bp
from app.routes.reservations import reservations_bp
from app.routes.resources import resources_bp
from app.services.sweeper import start_hold_sweeper
from app.utils.responses import success_response


def create_app(config_name: str | None = None) -> Flask:
    env_name = config_name or os.getenv("FLASK_ENV", "development")
    config_cls = CONFIG_MAP.get(env_name, CONFIG_MAP["development"])

    app = Flask(__name__)
    config_obj = config_cls() if callable(config_cls) else config_cls
    app.config.from_object(config_obj)

    db.init_app(app)
    migrate.init_app(app, db)
    jwt.init_app(app)
    cors_origins = app.config.get("CORS_ORIGINS") or ["https://seat-sure-jvd6.vercel.app"]
    cors.init_app(
        app,
        resources={
            r"/api/*": {
                "origins": cors_origins,
                "methods": ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
                "allow_headers": ["Content-Type", "Authorization", "Idempotency-Key"],
                "expose_headers": ["Content-Type", "Authorization"],
            }
        },
        supports_credentials=False,
    )
    limiter.init_app(app)

    from app import models  # noqa: F401

    register_jwt_handlers()
    register_error_handlers(app)

    app.register_blueprint(auth_bp)
    app.register_blueprint(events_bp)
    app.register_blueprint(holds_bp)
    app.register_blueprint(bookings_bp)
    app.register_blueprint(organizer_bp)
    app.register_blueprint(domains_bp)
    app.register_blueprint(resources_bp)
    app.register_blueprint(reservations_bp)
    app.register_blueprint(provider_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(innovations_bp)

    @app.get("/api/health")
    def health_check():
        return success_response({"status": "healthy"}, message="SeatSure API is running")

    @app.cli.command("seed")
    @click.option("--admin-email", default=None, help="Optional admin email to create or promote")
    @click.option("--admin-password", default=None, help="Password for created admin user")
    def seed_command(admin_email: str | None, admin_password: str | None):
        """Seed canonical roles, 6 domain categories, and an optional admin user."""
        from app.models.user import Role, User, UserRole
        from app.services.seed_service import ensure_base_seed_data
        from app.utils.time import utcnow

        ensure_base_seed_data()
        if admin_email and admin_password:
            cleaned_email = admin_email.strip().lower()
            user = User.query.filter_by(email=cleaned_email).first()
            if user is None:
                user = User(
                    full_name="Platform Admin",
                    email=cleaned_email,
                    password_hash=generate_password_hash(admin_password),
                    role="admin",
                    is_active=True,
                    email_verified=True,
                    email_verified_at=utcnow(),
                )
                db.session.add(user)
                db.session.flush()
            else:
                user.role = "admin"
                user.email_verified = True
                user.email_verified_at = user.email_verified_at or utcnow()
            admin_role = Role.query.filter_by(name="admin").first()
            if admin_role and not UserRole.query.filter_by(user_id=user.id, role_id=admin_role.id).first():
                db.session.add(UserRole(user_id=user.id, role_id=admin_role.id))
            db.session.commit()
            click.echo(f"Seeded domains, roles, and admin user {cleaned_email}.")
        else:
            click.echo("Seeded canonical roles and 6 domain categories.")

    if app.config.get("ENABLE_SWEEPER", True) and not app.config.get("TESTING", False):
        if not app.debug or os.environ.get("WERKZEUG_RUN_MAIN") == "true":
            start_hold_sweeper(app)

    return app
