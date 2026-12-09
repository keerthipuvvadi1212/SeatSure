from flask import Blueprint, request
from app.middleware.auth import require_role
from app.models.user import User
from app.services.reservation_engine.cancellation_engine import (
    cancel_reservation,
    cancel_resource_hold,
)
from app.services.reservation_engine.confirmation_engine import confirm_resource_hold
from app.services.reservation_engine.query_service import (
    get_user_reservation,
    get_user_resource_hold,
    list_user_reservations,
    list_user_resource_holds,
)
from app.utils.errors import AppError
from app.utils.responses import success_response
from app.utils.validators import parse_uuid

reservations_bp = Blueprint("reservations", __name__, url_prefix="/api/reservations")


@reservations_bp.get("/holds")
@require_role("consumer", "user", "admin")
def list_resource_holds_route(current_user: User):
    status_filter = request.args.get("status")
    holds = list_user_resource_holds(current_user, status_filter=status_filter)
    return success_response({"holds": holds}, message="Resource holds fetched successfully")


@reservations_bp.get("/holds/<string:hold_id>")
@require_role("consumer", "user", "admin")
def get_resource_hold_route(hold_id: str, current_user: User):
    parsed_id = parse_uuid(hold_id, "hold ID")
    hold = get_user_resource_hold(current_user, parsed_id)
    return success_response({"hold": hold}, message="Resource hold fetched successfully")


@reservations_bp.post("/holds/<string:hold_id>/confirm")
@require_role("consumer", "user", "admin")
def confirm_resource_hold_route(hold_id: str, current_user: User):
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
    reservation, is_replay = confirm_resource_hold(current_user, parsed_id, idempotency_key)
    message = (
        "Reservation already confirmed (idempotent replay)"
        if is_replay
        else "Reservation confirmed successfully"
    )
    return success_response(
        {"reservation": reservation, "idempotent_replay": is_replay},
        message=message,
        status_code=200,
    )


@reservations_bp.post("/holds/<string:hold_id>/cancel")
@require_role("consumer", "user", "admin")
def cancel_resource_hold_route(hold_id: str, current_user: User):
    parsed_id = parse_uuid(hold_id, "hold ID")
    hold = cancel_resource_hold(current_user, parsed_id)
    return success_response({"hold": hold}, message="Hold cancelled and inventory restored")


@reservations_bp.get("/my")
@require_role("consumer", "user", "admin")
def list_my_reservations_route(current_user: User):
    status_filter = request.args.get("status")
    reservations = list_user_reservations(current_user, status_filter=status_filter)
    return success_response({"reservations": reservations}, message="Reservations fetched successfully")


@reservations_bp.get("/<string:reservation_id>")
@require_role("consumer", "user", "admin")
def get_reservation_route(reservation_id: str, current_user: User):
    parsed_id = parse_uuid(reservation_id, "reservation ID")
    reservation = get_user_reservation(current_user, parsed_id)
    return success_response({"reservation": reservation}, message="Reservation fetched successfully")


@reservations_bp.post("/<string:reservation_id>/cancel")
@require_role("consumer", "user", "admin")
def cancel_reservation_route(reservation_id: str, current_user: User):
    parsed_id = parse_uuid(reservation_id, "reservation ID")
    reservation = cancel_reservation(current_user, parsed_id)
    return success_response({"reservation": reservation}, message="Reservation cancelled and inventory restored")
