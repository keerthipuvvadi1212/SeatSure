from flask import Blueprint, current_app, request
from app.middleware.auth import require_auth, require_role
from app.models.user import User
from app.services.event_service import (
    create_event,
    delete_event,
    get_event_detail,
    list_events,
    update_event,
)
from app.services.hold_service import create_hold
from app.services.reconcile_service import get_event_inventory_snapshot
from app.services.seat_map_service import get_event_seat_map
from app.utils.responses import success_response
from app.utils.validators import parse_uuid

events_bp = Blueprint("events", __name__, url_prefix="/api/events")


@events_bp.post("")
@require_role("organizer")
def create_event_route(current_user: User):
    payload = request.get_json(silent=True)
    event = create_event(current_user, payload)
    return success_response({"event": event}, message="Event created successfully", status_code=201)


@events_bp.get("")
def list_events_route():
    filters = {
        "search": request.args.get("search") or request.args.get("q"),
        "location": request.args.get("location"),
        "availability": request.args.get("availability"),
        "upcoming": request.args.get("upcoming"),
    }
    events = list_events(filters)
    return success_response({"events": events}, message="Events fetched successfully")


@events_bp.get("/<string:event_id>")
def get_event_route(event_id: str):
    parsed_id = parse_uuid(event_id, "event ID")
    event = get_event_detail(parsed_id)
    return success_response({"event": event}, message="Event details fetched successfully")


@events_bp.put("/<string:event_id>")
@require_role("organizer")
def update_event_route(event_id: str, current_user: User):
    parsed_id = parse_uuid(event_id, "event ID")
    payload = request.get_json(silent=True)
    event = update_event(current_user, parsed_id, payload)
    return success_response({"event": event}, message="Event updated successfully")


@events_bp.delete("/<string:event_id>")
@require_role("organizer")
def delete_event_route(event_id: str, current_user: User):
    parsed_id = parse_uuid(event_id, "event ID")
    delete_event(current_user, parsed_id)
    return success_response(message="Event deleted successfully")


@events_bp.get("/<string:event_id>/availability")
def get_event_availability_route(event_id: str):
    parsed_id = parse_uuid(event_id, "event ID")
    snapshot = get_event_inventory_snapshot(parsed_id, expire_first=True)
    return success_response({"availability": snapshot}, message="Availability fetched successfully")


@events_bp.get("/<string:event_id>/seat-map")
def get_event_seat_map_route(event_id: str):
    parsed_id = parse_uuid(event_id, "event ID")
    seat_map = get_event_seat_map(parsed_id)
    return success_response({"seat_map": seat_map}, message="Seat map fetched successfully")


@events_bp.post("/<string:event_id>/holds")
@require_role("consumer", "user", "admin")
def create_hold_route(event_id: str, current_user: User):
    parsed_id = parse_uuid(event_id, "event ID")
    payload = request.get_json(silent=True)
    ttl_seconds = int(current_app.config.get("HOLD_TTL_SECONDS", 120))
    hold = create_hold(current_user, parsed_id, payload, ttl_seconds=ttl_seconds)
    return success_response({"hold": hold}, message="Seats held successfully", status_code=201)
