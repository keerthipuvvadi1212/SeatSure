from flask import Blueprint, request
from flask_jwt_extended import get_jwt_identity, verify_jwt_in_request
from app.extensions import db
from app.middleware.auth import require_auth, require_role
from app.models.user import User
from app.services.group_service import (
    cancel_group_reservation,
    confirm_group_reservation,
    create_group_reservation,
    list_user_groups,
    respond_group_invite,
)
from app.services.innovation_service import (
    decide_reservation_approval,
    set_resource_maintenance,
    verify_qr_checkin,
)
from app.services.insights_service import (
    get_demand_analytics,
    get_green_analytics,
    get_resource_recommendations,
)
from app.services.notification_service import (
    list_user_notifications,
    mark_all_notifications_read,
    mark_notification_read,
)
from app.services.reschedule_service import reschedule_reservation
from app.services.waitlist_service import (
    cancel_waitlist_entry,
    claim_waitlist_offer,
    join_waitlist,
    list_user_waitlist,
)
from app.utils.errors import AppError
from app.utils.responses import success_response
from app.utils.validators import parse_uuid

innovations_bp = Blueprint("innovations", __name__, url_prefix="/api")


def _optional_user() -> User | None:
    try:
        verify_jwt_in_request(optional=True)
        identity = get_jwt_identity()
        if not identity:
            return None
        return db.session.get(User, parse_uuid(identity, "user ID"))
    except Exception:
        return None


# --- A. Smart Recommendations ---
@innovations_bp.get("/recommendations")
def recommendations_route():
    user = _optional_user()
    filters = {
        "location": request.args.get("location"),
        "domain": request.args.get("domain"),
        "prefer_ev": request.args.get("prefer_ev"),
    }
    data = get_resource_recommendations(user, filters)
    return success_response(data, message="Recommendations generated")


# --- B. Smart Waitlist ---
@innovations_bp.post("/resources/<string:resource_id>/waitlist")
@require_role("consumer", "user", "admin")
def join_waitlist_route(resource_id: str, current_user: User):
    parsed_id = parse_uuid(resource_id, "resource ID")
    payload = request.get_json(silent=True) or {}
    entry = join_waitlist(current_user, parsed_id, payload)
    return success_response({"waitlist": entry}, message="Joined waitlist successfully", status_code=201)


@innovations_bp.get("/waitlist/my")
@require_role("consumer", "user", "admin")
def my_waitlist_route(current_user: User):
    entries = list_user_waitlist(current_user)
    return success_response({"waitlist": entries}, message="Waitlist entries fetched")


@innovations_bp.post("/waitlist/<string:entry_id>/claim")
@require_role("consumer", "user", "admin")
def claim_waitlist_route(entry_id: str, current_user: User):
    parsed_id = parse_uuid(entry_id, "waitlist ID")
    payload = request.get_json(silent=True) or {}
    res = claim_waitlist_offer(current_user, parsed_id, payload)
    return success_response(res, message="Waitlist offer claimed into temporary hold", status_code=201)


@innovations_bp.post("/waitlist/<string:entry_id>/cancel")
@require_role("consumer", "user", "admin")
def cancel_waitlist_route(entry_id: str, current_user: User):
    parsed_id = parse_uuid(entry_id, "waitlist ID")
    entry = cancel_waitlist_entry(current_user, parsed_id)
    return success_response({"waitlist": entry}, message="Waitlist entry cancelled")


# --- C. Group Reservations ---
@innovations_bp.post("/groups")
@require_role("consumer", "user", "admin")
def create_group_route(current_user: User):
    payload = request.get_json(silent=True)
    res = create_group_reservation(current_user, payload)
    return success_response(res, message="Group reservation created", status_code=201)


@innovations_bp.get("/groups/my")
@require_role("consumer", "user", "admin")
def my_groups_route(current_user: User):
    groups = list_user_groups(current_user)
    return success_response({"groups": groups}, message="Group reservations fetched")


@innovations_bp.post("/groups/<string:group_id>/respond")
@require_role("consumer", "user", "admin")
def respond_group_route(group_id: str, current_user: User):
    parsed_id = parse_uuid(group_id, "group ID")
    payload = request.get_json(silent=True) or {}
    group = respond_group_invite(current_user, parsed_id, payload.get("decision"))
    return success_response({"group": group}, message="Group response recorded")


@innovations_bp.post("/groups/<string:group_id>/confirm")
@require_role("consumer", "user", "admin")
def confirm_group_route(group_id: str, current_user: User):
    parsed_id = parse_uuid(group_id, "group ID")
    header_key = request.headers.get("Idempotency-Key")
    body = request.get_json(silent=True) or {}
    idem_key = header_key or body.get("idempotency_key")
    if not idem_key:
        raise AppError("idempotency_key is required", status_code=400, code="VALIDATION_ERROR")
    res = confirm_group_reservation(current_user, parsed_id, idem_key)
    return success_response(res, message="Group reservation confirmed")


@innovations_bp.post("/groups/<string:group_id>/cancel")
@require_role("consumer", "user", "admin")
def cancel_group_route(group_id: str, current_user: User):
    parsed_id = parse_uuid(group_id, "group ID")
    group = cancel_group_reservation(current_user, parsed_id)
    return success_response({"group": group}, message="Group reservation cancelled")


# --- D. Flexible Rescheduling ---
@innovations_bp.post("/reservations/<string:reservation_id>/reschedule")
@require_role("consumer", "user", "admin")
def reschedule_reservation_route(reservation_id: str, current_user: User):
    parsed_id = parse_uuid(reservation_id, "reservation ID")
    payload = request.get_json(silent=True)
    res = reschedule_reservation(current_user, parsed_id, payload)
    return success_response({"reservation": res}, message="Reservation rescheduled successfully")


# --- E. Real-Time Notifications ---
@innovations_bp.get("/notifications")
@require_auth
def list_notifications_route(current_user: User):
    unread_only = request.args.get("unread_only", "false").lower() == "true"
    data = list_user_notifications(current_user, unread_only=unread_only)
    return success_response(data, message="Notifications fetched")


@innovations_bp.patch("/notifications/<string:notification_id>/read")
@require_auth
def mark_notification_read_route(notification_id: str, current_user: User):
    parsed_id = parse_uuid(notification_id, "notification ID")
    note = mark_notification_read(current_user, parsed_id)
    return success_response({"notification": note}, message="Notification marked as read")


@innovations_bp.post("/notifications/read-all")
@require_auth
def mark_all_notifications_read_route(current_user: User):
    updated = mark_all_notifications_read(current_user)
    return success_response({"marked_read": updated}, message="All notifications marked as read")


# --- F & G. Predictive Demand & Green Analytics ---
@innovations_bp.get("/analytics/demand")
@require_role("provider", "organizer", "admin")
def demand_analytics_route(current_user: User):
    data = get_demand_analytics(current_user)
    return success_response(data, message="Demand analytics fetched")


@innovations_bp.get("/analytics/green")
@require_role("provider", "organizer", "admin")
def green_analytics_route(current_user: User):
    data = get_green_analytics(current_user)
    return success_response(data, message="Green utilization analytics fetched")


# --- H, I, J. Maintenance, Approvals & QR Smart Check-In ---
@innovations_bp.post("/provider/resources/<string:resource_id>/maintenance")
@require_role("provider", "organizer", "admin")
def resource_maintenance_route(resource_id: str, current_user: User):
    parsed_id = parse_uuid(resource_id, "resource ID")
    payload = request.get_json(silent=True)
    res = set_resource_maintenance(current_user, parsed_id, payload)
    return success_response(res, message="Resource maintenance state updated")


@innovations_bp.post("/provider/reservations/<string:reservation_id>/decision")
@require_role("provider", "organizer", "admin")
def reservation_approval_route(reservation_id: str, current_user: User):
    parsed_id = parse_uuid(reservation_id, "reservation ID")
    payload = request.get_json(silent=True)
    res = decide_reservation_approval(current_user, parsed_id, payload)
    return success_response({"reservation": res}, message="Reservation approval decision recorded")


@innovations_bp.post("/checkin/verify")
@require_role("provider", "organizer", "admin")
def qr_checkin_verify_route(current_user: User):
    payload = request.get_json(silent=True)
    res = verify_qr_checkin(current_user, payload)
    return success_response(res, message="Check-in verified successfully")
