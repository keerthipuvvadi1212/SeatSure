from flask import Blueprint
from app.middleware.auth import require_role
from app.models.user import User
from app.services.resource_service import get_provider_dashboard, get_provider_reservations
from app.utils.responses import success_response

provider_bp = Blueprint("provider", __name__, url_prefix="/api/provider")


@provider_bp.get("/dashboard")
@require_role("provider", "organizer")
def provider_dashboard_route(current_user: User):
    data = get_provider_dashboard(current_user)
    return success_response(data, message="Provider dashboard fetched successfully")


@provider_bp.get("/resources")
@require_role("provider", "organizer")
def provider_resources_route(current_user: User):
    data = get_provider_dashboard(current_user)
    return success_response({"resources": data["resources"]}, message="Provider resources fetched successfully")


@provider_bp.get("/reservations")
@require_role("provider", "organizer")
def provider_reservations_route(current_user: User):
    reservations = get_provider_reservations(current_user)
    return success_response({"reservations": reservations}, message="Provider reservations fetched successfully")
