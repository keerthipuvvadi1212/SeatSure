from flask import Flask
from sqlalchemy.exc import IntegrityError, OperationalError
from werkzeug.exceptions import HTTPException
from app.utils.errors import AppError
from app.utils.responses import error_response


def register_error_handlers(app: Flask) -> None:
    @app.errorhandler(AppError)
    def handle_app_error(err: AppError):
        return error_response(err.message, status_code=err.status_code, code=err.code, details=err.details)

    @app.errorhandler(IntegrityError)
    def handle_integrity_error(err: IntegrityError):
        return error_response(
            "Database constraint violation occurred",
            status_code=409,
            code="CONFLICT",
        )

    @app.errorhandler(OperationalError)
    def handle_operational_error(err: OperationalError):
        app.logger.error("PostgreSQL operational error: %s", err)
        return error_response(
            "Database connection failed. Ensure PostgreSQL is running on port 5432.",
            status_code=503,
            code="DATABASE_UNAVAILABLE",
        )

    @app.errorhandler(HTTPException)
    def handle_http_exception(err: HTTPException):
        return error_response(
            err.description or err.name,
            status_code=err.code or 500,
            code=err.name.upper().replace(" ", "_"),
        )

    @app.errorhandler(Exception)
    def handle_unexpected_error(err: Exception):
        app.logger.exception("Unhandled exception: %s", err)
        return error_response(
            "An unexpected internal error occurred",
            status_code=500,
            code="INTERNAL_SERVER_ERROR",
        )
