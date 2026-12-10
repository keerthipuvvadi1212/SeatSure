import re
import uuid
from datetime import datetime, timezone
from app.utils.errors import AppError

EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def parse_uuid(value: str, label: str = "ID") -> uuid.UUID:
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        raise AppError(f"Invalid {label} format", status_code=400, code="INVALID_UUID")


def require_non_empty_string(value, field_name: str, max_length: int = 255) -> str:
    if not isinstance(value, str) or not value.strip():
        raise AppError(f"{field_name} is required", status_code=400, code="VALIDATION_ERROR")
    cleaned = value.strip()
    if len(cleaned) > max_length:
        raise AppError(
            f"{field_name} must be at most {max_length} characters",
            status_code=400,
            code="VALIDATION_ERROR",
        )
    return cleaned


def validate_email(email: str) -> str:
    cleaned = require_non_empty_string(email, "Email", max_length=255).lower()
    if not EMAIL_REGEX.match(cleaned):
        raise AppError("Please enter a valid email address", status_code=400, code="INVALID_EMAIL")
    return cleaned


def parse_positive_int(value, field_name: str = "quantity") -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise AppError(f"{field_name} must be a positive integer", status_code=400, code="INVALID_QUANTITY")
    if value <= 0:
        raise AppError(f"{field_name} must be greater than zero", status_code=400, code="INVALID_QUANTITY")
    return value


def parse_iso_datetime(value: str, field_name: str = "event_date") -> datetime:
    if not isinstance(value, str) or not value.strip():
        raise AppError(f"{field_name} is required", status_code=400, code="VALIDATION_ERROR")
    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError:
        raise AppError(
            f"{field_name} must be a valid ISO-8601 datetime",
            status_code=400,
            code="INVALID_DATETIME",
        )
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


_VEHICLE_TYPE_ALIASES = {
    "car": "car",
    "sedan": "car",
    "hatchback": "car",
    "bike": "bike",
    "two_wheeler": "bike",
    "two-wheeler": "bike",
    "twowheeler": "bike",
    "motorcycle": "bike",
    "scooter": "bike",
    "suv": "suv",
    "ev": "ev",
    "electric": "ev",
    "electric_vehicle": "ev",
    "any": "any",
    "all": "any",
}


def normalize_parking_vehicle_type(value, allow_any: bool = False) -> str:
    if not isinstance(value, str) or not value.strip():
        raise AppError("vehicle_type is required", status_code=400, code="INVALID_VEHICLE_TYPE")
    key = value.strip().lower().replace(" ", "_")
    canonical = _VEHICLE_TYPE_ALIASES.get(key)
    if canonical is None or (canonical == "any" and not allow_any):
        allowed = "car, bike, suv, ev, or any" if allow_any else "car, bike, suv, or ev"
        raise AppError(
            f"Unsupported vehicle_type '{value}'. Allowed values: {allowed}.",
            status_code=400,
            code="INVALID_VEHICLE_TYPE",
        )
    return canonical
