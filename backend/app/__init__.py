import os
from flask import Flask
from app.config import CONFIG_MAP
from app.extensions import cors, db, jwt, limiter, migrate
from app.middleware.auth import register_jwt_handlers
from app.middleware.error_handlers import register_error_handlers
from app.routes.auth import auth_bp
from app.routes.bookings import bookings_bp
from app.routes.events import events_bp
from app.routes.holds import holds_bp
from app.routes.organizer import organizer_bp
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
    cors.init_app(
        app,
        resources={r"/api/*": {"origins": app.config.get("CORS_ORIGINS", ["*"])}},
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

    @app.get("/api/health")
    def health_check():
        return success_response({"status": "healthy"}, message="SeatSure API is running")

    if app.config.get("ENABLE_SWEEPER", True) and not app.config.get("TESTING", False):
        # Avoid starting duplicate sweepers when Flask's reloader spawns a parent process.
        if not app.debug or os.environ.get("WERKZEUG_RUN_MAIN") == "true":
            start_hold_sweeper(app)

    return app
