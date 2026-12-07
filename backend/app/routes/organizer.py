from flask import Blueprint
from app.middleware.auth import require_role
from app.models.user import User
from app.services.event_service import get_organizer_dashboard, get_organizer_events
from app.utils.responses import success_response

organizer_bp = Blueprint("organizer", __name__, url_prefix="/api/organizer")


@organizer_bp.get("/dashboard")
@require_role("organizer")
def organizer_dashboard_route(current_user: User):
    dashboard = get_organizer_dashboard(current_user)
    return success_response(dashboard, message="Organizer dashboard fetched successfully")


@organizer_bp.get("/events")
@require_role("organizer")
def organizer_events_route(current_user: User):
    events = get_organizer_events(current_user)
    return success_response({"events": events}, message="Organizer events fetched successfully")
