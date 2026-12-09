import secrets
import uuid
from sqlalchemy import select
from app.extensions import db
from app.middleware.auth import require_approved_provider
from app.models.booking import Booking
from app.models.domain import Resource
from app.models.innovations import MaintenanceWindow
from app.models.reservation import Reservation, ResourceAllocation, ResourceHold
from app.models.user import User, canonicalize_role
from app.services.audit_service import record_audit_log
from app.services.notification_service import create_notification
from app.services.reservation_engine.expiration_engine import release_allocation_inventory_in_tx
from app.services.waitlist_service import notify_waitlist_on_release
from app.utils.errors import AppError
from app.utils.time import utcnow
from app.utils.validators import require_non_empty_string


def decide_reservation_approval(actor: User, reservation_id: uuid.UUID, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")
    decision = require_non_empty_string(data.get("decision"), "decision", max_length=20).lower()
    if decision not in {"approved", "rejected"}:
        raise AppError("decision must be 'approved' or 'rejected'", status_code=400, code="VALIDATION_ERROR")
    reason = (data.get("reason") or "").strip()[:255] if isinstance(data.get("reason"), str) else None

    res = db.session.get(Reservation, reservation_id)
    if res is None:
        raise AppError("Reservation not found", status_code=404, code="RESERVATION_NOT_FOUND")

    resource = db.session.get(Resource, res.resource_id)
    is_admin = canonicalize_role(actor.role) == "admin"
    if not is_admin:
        provider = require_approved_provider(actor)
        if resource.provider_id != provider.id:
            raise AppError("You can only review reservations for your own resources", status_code=403, code="FORBIDDEN")

    if res.approval_status != "pending_approval":
        raise AppError("Reservation is not awaiting approval", status_code=409, code="NOT_PENDING_APPROVAL")

    res.approval_status = decision
    res.approval_reason = reason
    res.approved_by = actor.id

    if decision == "approved":
        if not res.checkin_token:
            res.checkin_token = secrets.token_urlsafe(24)
        create_notification(
            res.user_id,
            "approval_approved",
            f"Reservation approved: {res.reference_code}",
            f"Your reservation for {resource.title} has been approved and is ready for check-in.",
            entity_type="reservation",
            entity_id=str(res.id),
        )
    else:
        res.status = "cancelled"
        alloc = db.session.execute(
            select(ResourceAllocation).where(ResourceAllocation.hold_id == res.hold_id).with_for_update()
        ).scalar_one_or_none()
        if alloc and alloc.status != "released":
            release_allocation_inventory_in_tx(resource, alloc)
        create_notification(
            res.user_id,
            "approval_rejected",
            f"Reservation declined: {res.reference_code}",
            f"Your reservation for {resource.title} was declined{f': {reason}' if reason else '.'}",
            entity_type="reservation",
            entity_id=str(res.id),
        )

    record_audit_log(actor.id, f"reservation.{decision}", "reservation", res.id, {"reason": reason})
    db.session.commit()
    if decision == "rejected":
        notify_waitlist_on_release(resource.id)
    return res.to_dict()


def verify_qr_checkin(actor: User, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")
    token = require_non_empty_string(data.get("token") or data.get("reference_code"), "token", max_length=128)
    is_admin = canonicalize_role(actor.role) == "admin"

    res = db.session.execute(
        select(Reservation).where((Reservation.checkin_token == token) | (Reservation.reference_code == token))
    ).scalar_one_or_none()
    if res is not None:
        resource = db.session.get(Resource, res.resource_id)
        if not is_admin:
            provider = require_approved_provider(actor)
            if resource.provider_id != provider.id:
                raise AppError("You can only check in reservations for your own resources", status_code=403, code="FORBIDDEN")
        if res.status != "confirmed":
            raise AppError("Cancelled reservations cannot be checked in", status_code=409, code="RESERVATION_CANCELLED")
        if res.approval_status != "approved":
            raise AppError("Reservation requires approval before check-in", status_code=409, code="APPROVAL_REQUIRED")
        if res.checked_in_at is not None:
            raise AppError("Already checked in", status_code=409, code="ALREADY_CHECKED_IN")

        res.checked_in_at = utcnow()
        res.checked_in_by = actor.id
        record_audit_log(actor.id, "reservation.checked_in", "reservation", res.id, {"reference_code": res.reference_code})
        db.session.commit()
        return {"type": "reservation", "record": res.to_dict()}

    booking = db.session.execute(
        select(Booking).where((Booking.checkin_token == token) | (Booking.reference_code == token))
    ).scalar_one_or_none()
    if booking is not None:
        if not is_admin and booking.event.organizer_id != actor.id:
            raise AppError("You can only check in bookings for your own events", status_code=403, code="FORBIDDEN")
        if booking.status != "confirmed":
            raise AppError("Cancelled bookings cannot be checked in", status_code=409, code="BOOKING_CANCELLED")
        if booking.checked_in_at is not None:
            raise AppError("Already checked in", status_code=409, code="ALREADY_CHECKED_IN")

        booking.checked_in_at = utcnow()
        booking.checked_in_by = actor.id
        record_audit_log(actor.id, "booking.checked_in", "booking", booking.id, {"reference_code": booking.reference_code})
        db.session.commit()
        return {"type": "booking", "record": booking.to_dict()}

    raise AppError("Invalid check-in QR token or reference code", status_code=404, code="CHECKIN_NOT_FOUND")


def set_resource_maintenance(provider_user: User, resource_id: uuid.UUID, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")
    enabled = bool(data.get("enabled", True))
    reason = (data.get("reason") or "Scheduled maintenance").strip()[:255]

    is_admin = canonicalize_role(provider_user.role) == "admin"
    resource = db.session.execute(select(Resource).where(Resource.id == resource_id).with_for_update()).scalar_one_or_none()
    if resource is None:
        db.session.rollback()
        raise AppError("Resource not found", status_code=404, code="RESOURCE_NOT_FOUND")

    if not is_admin:
        provider = require_approved_provider(provider_user)
        if resource.provider_id != provider.id:
            db.session.rollback()
            raise AppError("You can only manage maintenance for your own resources", status_code=403, code="FORBIDDEN")

    now = utcnow()
    affected_users = set()
    if enabled:
        resource.status = "maintenance"
        resource.maintenance_reason = reason
        db.session.add(
            MaintenanceWindow(
                resource_id=resource.id,
                created_by_user_id=provider_user.id,
                reason=reason,
                status="active",
            )
        )
        # Flag upcoming confirmed reservations and notify affected consumers
        confirmed_rows = (
            db.session.execute(
                select(Reservation).where(
                    Reservation.resource_id == resource.id,
                    Reservation.status == "confirmed",
                )
            )
            .scalars()
            .all()
        )
        for res in confirmed_rows:
            res.maintenance_affected = True
            affected_users.add(res.user_id)

        active_holds = (
            db.session.execute(
                select(ResourceHold).where(
                    ResourceHold.resource_id == resource.id,
                    ResourceHold.status == "active",
                )
            )
            .scalars()
            .all()
        )
        for hold in active_holds:
            affected_users.add(hold.user_id)

        for uid in affected_users:
            create_notification(
                uid,
                "maintenance_alert",
                f"Maintenance notice: {resource.title}",
                f"{resource.title} has entered maintenance ({reason}). Please check your reservation status.",
                entity_type="resource",
                entity_id=str(resource.id),
            )
    else:
        resource.status = "active"
        resource.maintenance_reason = None
        active_windows = (
            db.session.execute(
                select(MaintenanceWindow).where(
                    MaintenanceWindow.resource_id == resource.id,
                    MaintenanceWindow.status == "active",
                )
            )
            .scalars()
            .all()
        )
        for win in active_windows:
            win.status = "completed"
            win.ended_at = now

    record_audit_log(
        provider_user.id,
        "resource.maintenance_enabled" if enabled else "resource.maintenance_cleared",
        "resource",
        resource.id,
        {"reason": reason, "affected_users": len(affected_users)},
    )
    db.session.commit()
    return {"resource": resource.to_dict(include_units=True), "notified_users": len(affected_users)}
