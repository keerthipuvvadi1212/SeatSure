from flask import Blueprint, request
from sqlalchemy import select
from app.extensions import db
from app.middleware.auth import require_role
from app.models.domain import Resource
from app.models.reservation import Reservation
from app.models.user import User
from app.services.admin_service import (
    get_admin_overview,
    list_audit_logs,
    list_providers,
    list_users,
    update_domain_category,
    update_provider_status,
    update_user_by_admin,
)
from app.services.domain_service import list_domains
from app.services.reservation_engine.reconciliation_engine import reconcile_resource
from app.services.resource_service import list_resources
from app.utils.responses import success_response
from app.utils.validators import parse_uuid

admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")


@admin_bp.get("/overview")
@require_role("admin")
def admin_overview_route(current_user: User):
    overview = get_admin_overview()
    return success_response(overview, message="Admin overview fetched successfully")


@admin_bp.get("/users")
@require_role("admin")
def admin_users_route(current_user: User):
    role_filter = request.args.get("role")
    users = list_users(role_filter=role_filter)
    return success_response({"users": users}, message="Users fetched successfully")


@admin_bp.patch("/users/<string:user_id>")
@require_role("admin")
def admin_update_user_route(user_id: str, current_user: User):
    parsed_id = parse_uuid(user_id, "user ID")
    payload = request.get_json(silent=True)
    user = update_user_by_admin(current_user, parsed_id, payload)
    return success_response({"user": user}, message="User updated successfully")


@admin_bp.get("/providers")
@require_role("admin")
def admin_providers_route(current_user: User):
    status_filter = request.args.get("status")
    providers = list_providers(status_filter=status_filter)
    return success_response({"providers": providers}, message="Providers fetched successfully")


@admin_bp.patch("/providers/<string:provider_id>/status")
@require_role("admin")
def admin_provider_status_route(provider_id: str, current_user: User):
    parsed_id = parse_uuid(provider_id, "provider ID")
    payload = request.get_json(silent=True)
    provider = update_provider_status(current_user, parsed_id, payload)
    return success_response({"provider": provider}, message="Provider status updated successfully")


@admin_bp.get("/domains")
@require_role("admin")
def admin_domains_route(current_user: User):
    domains = list_domains(include_inactive=True)
    return success_response({"domains": domains}, message="All domains fetched successfully")


@admin_bp.patch("/domains/<string:domain_id>")
@require_role("admin")
def admin_update_domain_route(domain_id: str, current_user: User):
    parsed_id = parse_uuid(domain_id, "domain ID")
    payload = request.get_json(silent=True)
    domain = update_domain_category(current_user, parsed_id, payload)
    return success_response({"domain": domain}, message="Domain updated successfully")


@admin_bp.get("/resources")
@require_role("admin")
def admin_resources_route(current_user: User):
    filters = {
        "domain": request.args.get("domain"),
        "search": request.args.get("search"),
        "status": request.args.get("status") or "all",
    }
    resources = list_resources(filters)
    return success_response({"resources": resources}, message="Resources fetched successfully")


@admin_bp.get("/reservations")
@require_role("admin")
def admin_reservations_route(current_user: User):
    status_filter = request.args.get("status")
    query = select(Reservation).order_by(Reservation.created_at.desc())
    if status_filter:
        query = query.where(Reservation.status == status_filter.strip().lower())
    rows = db.session.execute(query.limit(200)).scalars().all()
    return success_response(
        {"reservations": [r.to_dict() for r in rows]},
        message="Platform reservations fetched successfully",
    )


@admin_bp.get("/audit-logs")
@require_role("admin")
def admin_audit_logs_route(current_user: User):
    limit = int(request.args.get("limit", "100"))
    logs = list_audit_logs(limit=limit)
    return success_response({"audit_logs": logs}, message="Audit logs fetched successfully")


@admin_bp.get("/reconciliation")
@require_role("admin")
def admin_reconciliation_route(current_user: User):
    resources = db.session.execute(select(Resource)).scalars().all()
    reports = [reconcile_resource(r.id, expire_first=True) for r in resources]
    all_reconciled = all(rep["reconciled"] for rep in reports)
    return success_response(
        {"all_reconciled": all_reconciled, "total_resources": len(reports), "reports": reports},
        message="Platform reconciliation report generated",
    )
