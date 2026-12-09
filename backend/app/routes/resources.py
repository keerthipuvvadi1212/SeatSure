from flask import Blueprint, request
from app.middleware.auth import require_auth, require_role
from app.models.user import User
from app.services.reservation_engine.hold_engine import create_resource_hold
from app.services.reservation_engine.reconciliation_engine import get_resource_time_window_availability
from app.services.resource_service import (
    create_resource,
    delete_resource,
    get_resource_detail,
    list_resources,
    update_resource,
)
from app.utils.responses import success_response
from app.utils.validators import parse_uuid

resources_bp = Blueprint("resources", __name__, url_prefix="/api/resources")


@resources_bp.get("")
def list_resources_route():
    filters = {
        "domain": request.args.get("domain") or request.args.get("domain_slug"),
        "search": request.args.get("search") or request.args.get("q"),
        "location": request.args.get("location"),
        "status": request.args.get("status") or "active",
    }
    resources = list_resources(filters)
    return success_response({"resources": resources}, message="Resources fetched successfully")


@resources_bp.post("")
@require_role("provider", "organizer")
def create_resource_route(current_user: User):
    payload = request.get_json(silent=True)
    resource = create_resource(current_user, payload)
    return success_response({"resource": resource}, message="Resource created successfully", status_code=201)


@resources_bp.get("/<string:resource_id>")
def get_resource_route(resource_id: str):
    parsed_id = parse_uuid(resource_id, "resource ID")
    resource = get_resource_detail(parsed_id, params=request.args)
    return success_response({"resource": resource}, message="Resource details fetched successfully")


@resources_bp.put("/<string:resource_id>")
@require_role("provider", "organizer")
def update_resource_route(resource_id: str, current_user: User):
    parsed_id = parse_uuid(resource_id, "resource ID")
    payload = request.get_json(silent=True)
    resource = update_resource(current_user, parsed_id, payload)
    return success_response({"resource": resource}, message="Resource updated successfully")


@resources_bp.delete("/<string:resource_id>")
@require_role("provider", "organizer")
def delete_resource_route(resource_id: str, current_user: User):
    parsed_id = parse_uuid(resource_id, "resource ID")
    delete_resource(current_user, parsed_id)
    return success_response(message="Resource deleted successfully")


@resources_bp.get("/<string:resource_id>/availability")
def get_resource_availability_route(resource_id: str):
    parsed_id = parse_uuid(resource_id, "resource ID")
    snapshot = get_resource_time_window_availability(parsed_id, params=request.args, expire_first=True)
    return success_response({"availability": snapshot}, message="Resource availability fetched successfully")


@resources_bp.post("/<string:resource_id>/holds")
@require_role("consumer", "user", "admin")
def create_resource_hold_route(resource_id: str, current_user: User):
    parsed_id = parse_uuid(resource_id, "resource ID")
    payload = request.get_json(silent=True)
    hold = create_resource_hold(current_user, parsed_id, payload)
    return success_response({"hold": hold}, message="Resource held successfully", status_code=201)
