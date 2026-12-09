import uuid
from sqlalchemy import func, select
from app.extensions import db
from app.models.booking import Booking
from app.models.domain import DomainCategory, Resource
from app.models.hold import Hold
from app.models.reservation import AuditLog, Reservation, ResourceHold
from app.models.user import Provider, Role, User, UserRole, canonicalize_role
from app.services.audit_service import record_audit_log
from app.services.seed_service import ensure_base_seed_data
from app.utils.errors import AppError
from app.utils.time import utcnow
from app.utils.validators import parse_positive_int, require_non_empty_string

ALLOWED_PROVIDER_STATUSES = {"pending", "approved", "suspended"}
ALLOWED_ADMIN_ASSIGNED_ROLES = {"consumer", "provider", "admin"}


def get_admin_overview() -> dict:
    ensure_base_seed_data()

    total_users = db.session.execute(select(func.count(User.id))).scalar_one()
    active_users = db.session.execute(select(func.count(User.id)).where(User.is_active.is_(True))).scalar_one()
    total_providers = db.session.execute(select(func.count(Provider.id))).scalar_one()
    approved_providers = db.session.execute(
        select(func.count(Provider.id)).where(Provider.status == "approved")
    ).scalar_one()
    suspended_providers = db.session.execute(
        select(func.count(Provider.id)).where(Provider.status == "suspended")
    ).scalar_one()
    pending_providers = db.session.execute(
        select(func.count(Provider.id)).where(Provider.status == "pending")
    ).scalar_one()

    total_domains = db.session.execute(select(func.count(DomainCategory.id))).scalar_one()
    active_domains = db.session.execute(
        select(func.count(DomainCategory.id)).where(DomainCategory.is_active.is_(True))
    ).scalar_one()
    total_resources = db.session.execute(select(func.count(Resource.id))).scalar_one()

    active_resource_holds = db.session.execute(
        select(func.count(ResourceHold.id)).where(ResourceHold.status == "active")
    ).scalar_one()
    confirmed_reservations = db.session.execute(
        select(func.count(Reservation.id)).where(Reservation.status == "confirmed")
    ).scalar_one()
    cancelled_reservations = db.session.execute(
        select(func.count(Reservation.id)).where(Reservation.status == "cancelled")
    ).scalar_one()
    legacy_confirmed = db.session.execute(
        select(func.count(Booking.id)).where(Booking.status == "confirmed")
    ).scalar_one()
    legacy_holds = db.session.execute(
        select(func.count(Hold.id)).where(Hold.status == "active")
    ).scalar_one()

    domain_rows = db.session.execute(select(DomainCategory).order_by(DomainCategory.name.asc())).scalars().all()
    domain_breakdown = []
    for dom in domain_rows:
        res_count = db.session.execute(
            select(func.count(Resource.id)).where(Resource.domain_id == dom.id)
        ).scalar_one()
        conf_count = db.session.execute(
            select(func.count(Reservation.id))
            .join(Resource, Reservation.resource_id == Resource.id)
            .where(Resource.domain_id == dom.id, Reservation.status == "confirmed")
        ).scalar_one()
        domain_breakdown.append(
            {
                **dom.to_dict(),
                "resource_count": int(res_count),
                "confirmed_reservations": int(conf_count),
            }
        )

    return {
        "metrics": {
            "total_users": int(total_users),
            "active_users": int(active_users),
            "total_providers": int(total_providers),
            "approved_providers": int(approved_providers),
            "suspended_providers": int(suspended_providers),
            "pending_providers": int(pending_providers),
            "total_domains": int(total_domains),
            "active_domains": int(active_domains),
            "total_resources": int(total_resources),
            "active_holds": int(active_resource_holds + legacy_holds),
            "confirmed_reservations": int(confirmed_reservations + legacy_confirmed),
            "cancelled_reservations": int(cancelled_reservations),
        },
        "domains": domain_breakdown,
    }


def list_users(role_filter: str | None = None) -> list[dict]:
    users = db.session.execute(select(User).order_by(User.created_at.desc())).scalars().all()
    if role_filter:
        target = canonicalize_role(role_filter)
        users = [u for u in users if target in u.get_role_names()]
    return [u.to_dict() for u in users]


def update_user_by_admin(admin_user: User, user_id: uuid.UUID, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    target = db.session.get(User, user_id)
    if target is None:
        raise AppError("User not found", status_code=404, code="USER_NOT_FOUND")

    if "is_active" in data:
        if not isinstance(data["is_active"], bool):
            raise AppError("is_active must be a boolean", status_code=400, code="VALIDATION_ERROR")
        if target.id == admin_user.id and not data["is_active"]:
            raise AppError("Administrators cannot suspend their own account", status_code=409, code="SELF_SUSPEND_BLOCKED")
        target.is_active = data["is_active"]

    if "role" in data:
        new_role = str(data["role"]).strip().lower()
        if new_role not in ALLOWED_ADMIN_ASSIGNED_ROLES:
            raise AppError("Role must be 'consumer', 'provider', or 'admin'", status_code=400, code="INVALID_ROLE")
        target.role = new_role
        ensure_base_seed_data()
        role_obj = db.session.execute(select(Role).where(Role.name == new_role)).scalar_one()
        existing_ur = db.session.execute(
            select(UserRole).where(UserRole.user_id == target.id, UserRole.role_id == role_obj.id)
        ).scalar_one_or_none()
        if existing_ur is None:
            db.session.add(UserRole(user_id=target.id, role_id=role_obj.id))
        if new_role == "provider" and target.provider_profile is None:
            db.session.add(
                Provider(
                    user_id=target.id,
                    organization_name=target.full_name,
                    provider_type="general",
                    status="approved",
                    verified_at=utcnow(),
                )
            )
        target.active_mode = new_role.upper()

    record_audit_log(
        admin_user.id,
        "admin.user_updated",
        "user",
        target.id,
        {"is_active": target.is_active, "role": target.role},
    )
    db.session.commit()
    return target.to_dict()


def list_providers(status_filter: str | None = None) -> list[dict]:
    query = select(Provider).order_by(Provider.created_at.desc())
    if status_filter:
        query = query.where(Provider.status == status_filter.strip().lower())
    providers = db.session.execute(query).scalars().all()
    items = []
    for p in providers:
        resource_count = db.session.execute(
            select(func.count(Resource.id)).where(Resource.provider_id == p.id)
        ).scalar_one()
        items.append({**p.to_dict(), "resource_count": int(resource_count)})
    return items


def update_provider_status(admin_user: User, provider_id: uuid.UUID, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")
    new_status = require_non_empty_string(data.get("status"), "status", max_length=20).lower()
    if new_status not in ALLOWED_PROVIDER_STATUSES:
        raise AppError(
            "Provider status must be 'pending', 'approved', or 'suspended'",
            status_code=400,
            code="INVALID_STATUS",
        )

    provider = db.session.get(Provider, provider_id)
    if provider is None:
        raise AppError("Provider not found", status_code=404, code="PROVIDER_NOT_FOUND")

    provider.status = new_status
    if new_status == "approved" and provider.verified_at is None:
        provider.verified_at = utcnow()

    record_audit_log(
        admin_user.id,
        f"admin.provider_{new_status}",
        "provider",
        provider.id,
        {"organization_name": provider.organization_name, "status": new_status},
    )
    db.session.commit()
    return provider.to_dict()


def update_domain_category(admin_user: User, domain_id: uuid.UUID, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    domain = db.session.get(DomainCategory, domain_id)
    if domain is None:
        raise AppError("Domain category not found", status_code=404, code="DOMAIN_NOT_FOUND")

    if "name" in data:
        domain.name = require_non_empty_string(data["name"], "Domain name", max_length=120)
    if "description" in data:
        domain.description = require_non_empty_string(data["description"], "Description", max_length=2000)
    if "default_hold_ttl_seconds" in data:
        domain.default_hold_ttl_seconds = parse_positive_int(
            data["default_hold_ttl_seconds"], "default_hold_ttl_seconds"
        )
    if "is_active" in data:
        if not isinstance(data["is_active"], bool):
            raise AppError("is_active must be a boolean", status_code=400, code="VALIDATION_ERROR")
        domain.is_active = data["is_active"]

    record_audit_log(
        admin_user.id,
        "admin.domain_updated",
        "domain_category",
        domain.id,
        {"slug": domain.slug, "is_active": domain.is_active, "ttl": domain.default_hold_ttl_seconds},
    )
    db.session.commit()
    return domain.to_dict()


def list_audit_logs(limit: int = 100) -> list[dict]:
    safe_limit = min(max(1, limit), 300)
    logs = (
        db.session.execute(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(safe_limit))
        .scalars()
        .all()
    )
    return [entry.to_dict() for entry in logs]
