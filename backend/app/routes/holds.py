from flask import Blueprint, request
from app.middleware.auth import require_role
from app.models.user import User
from app.services.hold_service import cancel_hold, confirm_hold, get_user_hold, list_user_holds
from app.utils.errors import AppError
from app.utils.responses import success_response
from app.utils.validators import parse_uuid

holds_bp = Blueprint("holds", __name__, url_prefix="/api/holds")


@holds_bp.get("")
@require_role("consumer", "user", "admin")
def list_holds_route(current_user: User):
    status_filter = request.args.get("status")
    holds = list_user_holds(current_user, status_filter=status_filter)
    return success_response({"holds": holds}, message="Holds fetched successfully")


@holds_bp.get("/<string:hold_id>")
@require_role("consumer", "user", "admin")
def get_hold_route(hold_id: str, current_user: User):
    parsed_id = parse_uuid(hold_id, "hold ID")
    hold = get_user_hold(current_user, parsed_id)
    return success_response({"hold": hold}, message="Hold fetched successfully")


@holds_bp.post("/<string:hold_id>/confirm")
@require_role("consumer", "user", "admin")
def confirm_hold_route(hold_id: str, current_user: User):
    parsed_id = parse_uuid(hold_id, "hold ID")
    header_key = request.headers.get("Idempotency-Key")
    body = request.get_json(silent=True) or {}
    body_key = body.get("idempotency_key") if isinstance(body, dict) else None

    if header_key and body_key and header_key.strip() != str(body_key).strip():
        raise AppError(
            "Conflicting idempotency keys in header and request body",
            status_code=400,
            code="CONFLICTING_IDEMPOTENCY_KEY",
        )

    idempotency_key = header_key or body_key
    booking, is_replay = confirm_hold(current_user, parsed_id, idempotency_key)
    message = "Booking already confirmed (idempotent replay)" if is_replay else "Booking confirmed successfully"
    return success_response(
        {"booking": booking, "idempotent_replay": is_replay},
        message=message,
        status_code=200,
    )


@holds_bp.post("/<string:hold_id>/cancel")
@require_role("consumer", "user", "admin")
def cancel_hold_route(hold_id: str, current_user: User):
    parsed_id = parse_uuid(hold_id, "hold ID")
    hold = cancel_hold(current_user, parsed_id)
    return success_response({"hold": hold}, message="Hold cancelled and seats released")
