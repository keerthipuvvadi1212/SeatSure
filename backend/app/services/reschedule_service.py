import uuid
from datetime import timedelta
from sqlalchemy import and_, select
from app.extensions import db
from app.models.domain import Resource, ResourceUnit
from app.models.reservation import Reservation, ResourceAllocation
from app.models.user import User
from app.services.audit_service import record_audit_log
from app.services.notification_service import create_notification
from app.services.reservation_engine.expiration_engine import expire_stale_resource_holds_in_tx
from app.utils.errors import AppError
from app.utils.time import utcnow
from app.utils.validators import parse_iso_datetime, parse_positive_int, parse_uuid


def reschedule_reservation(user: User, reservation_id: uuid.UUID, data: dict) -> dict:
    """
    Flexibly reschedule a time-slot or hybrid-dock confirmed reservation.
    Checks new availability first under row lock; preserves original reservation if unavailable.
    """
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    meta = db.session.get(Reservation, reservation_id)
    if meta is None:
        raise AppError("Reservation not found", status_code=404, code="RESERVATION_NOT_FOUND")
    if meta.user_id != user.id:
        raise AppError("You are not authorized to reschedule this reservation", status_code=403, code="FORBIDDEN")
    if meta.status != "confirmed":
        raise AppError("Only confirmed reservations can be rescheduled", status_code=409, code="RESERVATION_CANCELLED")
    if meta.checked_in_at is not None:
        raise AppError("Checked-in reservations cannot be rescheduled", status_code=409, code="ALREADY_CHECKED_IN")
    if meta.rescheduled_count >= 3:
        raise AppError("Maximum reschedule limit (3) reached for this reservation", status_code=409, code="RESCHEDULE_LIMIT_REACHED")

    now = utcnow()
    resource_id = meta.resource_id

    try:
        resource = (
            db.session.execute(
                select(Resource).where(Resource.id == resource_id).with_for_update().execution_options(populate_existing=True)
            )
            .scalar_one()
        )
        if resource.status != "active":
            db.session.rollback()
            raise AppError("Resource is currently unavailable for rescheduling", status_code=409, code="RESOURCE_INACTIVE")

        if resource.allocation_strategy not in {"unique_timeslot", "hybrid_dock"}:
            db.session.rollback()
            raise AppError(
                "Rescheduling is supported for time-slot and dock reservations",
                status_code=400,
                code="RESCHEDULE_UNSUPPORTED",
            )

        reservation = (
            db.session.execute(
                select(Reservation).where(Reservation.id == reservation_id).with_for_update().execution_options(populate_existing=True)
            )
            .scalar_one()
        )
        allocation = (
            db.session.execute(
                select(ResourceAllocation)
                .where(ResourceAllocation.hold_id == reservation.hold_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one_or_none()
        )

        expire_stale_resource_holds_in_tx(resource, now=now)

        new_start = parse_iso_datetime(data.get("slot_start") or data.get("arrival_time") or data.get("entry_time"), "slot_start")
        if data.get("slot_end") or data.get("exit_time"):
            new_end = parse_iso_datetime(data.get("slot_end") or data.get("exit_time"), "slot_end")
        else:
            duration_mins = parse_positive_int(data.get("duration_minutes", 60), "duration_minutes")
            new_end = new_start + timedelta(minutes=duration_mins)

        if new_end <= new_start or new_end <= now:
            raise AppError("New reservation window must be valid and end in the future", status_code=400, code="INVALID_TIME_WINDOW")

        target_unit_id = parse_uuid(data["unit_id"], "unit_id") if data.get("unit_id") else reservation.unit_id
        unit = (
            db.session.execute(
                select(ResourceUnit)
                .where(ResourceUnit.id == target_unit_id, ResourceUnit.resource_id == resource.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one_or_none()
        )
        if unit is None or unit.status != "available":
            raise AppError("Target unit is not available", status_code=409, code="UNIT_UNAVAILABLE")

        conflict_query = select(ResourceAllocation).where(
            ResourceAllocation.unit_id == unit.id,
            ResourceAllocation.status.in_(["active_hold", "confirmed"]),
            and_(ResourceAllocation.slot_start < new_end, ResourceAllocation.slot_end > new_start),
        )
        if allocation is not None:
            conflict_query = conflict_query.where(ResourceAllocation.id != allocation.id)

        if db.session.execute(conflict_query.limit(1)).scalar_one_or_none() is not None:
            raise AppError(
                "Requested new time slot conflicts with an existing allocation; original booking preserved",
                status_code=409,
                code="TIME_SLOT_CONFLICT",
            )

        reservation.unit_id = unit.id
        reservation.slot_start = new_start
        reservation.slot_end = new_end
        reservation.rescheduled_count += 1
        if allocation is not None:
            allocation.unit_id = unit.id
            allocation.slot_start = new_start
            allocation.slot_end = new_end

        create_notification(
            user.id,
            "reservation_rescheduled",
            f"Reservation rescheduled: {reservation.reference_code}",
            f"Your reservation on {resource.title} ({unit.unit_code}) was moved to {new_start.isoformat()}.",
            entity_type="reservation",
            entity_id=str(reservation.id),
        )
        record_audit_log(
            user.id,
            "reservation.rescheduled",
            "reservation",
            reservation.id,
            {"unit_id": str(unit.id), "slot_start": new_start.isoformat(), "slot_end": new_end.isoformat()},
        )
        db.session.commit()
        return reservation.to_dict()
    except AppError:
        db.session.rollback()
        raise
    except Exception:
        db.session.rollback()
        raise
