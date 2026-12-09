import uuid
from sqlalchemy import select
from app.extensions import db
from app.models.domain import Resource
from app.models.reservation import Reservation, ResourceAllocation, ResourceHold
from app.models.user import User
from app.services.audit_service import record_audit_log
from app.services.notification_service import create_notification
from app.services.reservation_engine.expiration_engine import release_allocation_inventory_in_tx
from app.services.waitlist_service import notify_waitlist_on_release
from app.utils.errors import AppError
from app.utils.time import utcnow


def cancel_resource_hold(user: User, hold_id: uuid.UUID) -> dict:
    """Cancel an active multi-domain hold and release its allocation exactly once."""
    now = utcnow()
    hold_meta = db.session.get(ResourceHold, hold_id)
    if hold_meta is None:
        raise AppError("Hold not found", status_code=404, code="HOLD_NOT_FOUND")
    if hold_meta.user_id != user.id:
        raise AppError("You are not authorized to cancel this hold", status_code=403, code="FORBIDDEN")

    resource_id = hold_meta.resource_id
    try:
        resource = (
            db.session.execute(
                select(Resource)
                .where(Resource.id == resource_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one()
        )
        hold = (
            db.session.execute(
                select(ResourceHold)
                .where(ResourceHold.id == hold_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one()
        )
        allocation = (
            db.session.execute(
                select(ResourceAllocation)
                .where(ResourceAllocation.hold_id == hold_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one_or_none()
        )

        if hold.status == "cancelled":
            db.session.rollback()
            raise AppError("Hold is already cancelled", status_code=409, code="HOLD_ALREADY_CANCELLED")
        if hold.status == "confirmed":
            db.session.rollback()
            raise AppError(
                "Hold is already confirmed; cancel the reservation instead",
                status_code=409,
                code="HOLD_ALREADY_CONFIRMED",
            )
        if hold.status == "expired" or (hold.status == "active" and hold.expires_at <= now):
            if hold.status == "active":
                hold.status = "expired"
                if allocation is not None and allocation.status != "released":
                    release_allocation_inventory_in_tx(resource, allocation)
                db.session.commit()
            else:
                db.session.rollback()
            raise AppError("Hold has already expired", status_code=409, code="HOLD_EXPIRED")

        hold.status = "cancelled"
        if allocation is not None and allocation.status != "released":
            release_allocation_inventory_in_tx(resource, allocation)

        create_notification(
            user.id,
            "reservation_cancelled",
            "Hold cancelled",
            f"Your hold on {resource.title} was cancelled and inventory has been restored.",
            entity_type="resource_hold",
            entity_id=str(hold.id),
        )
        record_audit_log(
            user.id,
            "hold.cancelled",
            "resource_hold",
            hold.id,
            {"resource_id": str(resource.id), "quantity": hold.quantity},
        )
        db.session.commit()
        notify_waitlist_on_release(resource.id)
        return hold.to_dict()
    except AppError:
        raise
    except Exception:
        db.session.rollback()
        raise


def cancel_reservation(user: User, reservation_id: uuid.UUID) -> dict:
    """Cancel a confirmed multi-domain reservation and restore inventory exactly once."""
    res_meta = db.session.get(Reservation, reservation_id)
    if res_meta is None:
        raise AppError("Reservation not found", status_code=404, code="RESERVATION_NOT_FOUND")
    if res_meta.user_id != user.id:
        raise AppError("You are not authorized to cancel this reservation", status_code=403, code="FORBIDDEN")

    resource_id = res_meta.resource_id
    try:
        resource = (
            db.session.execute(
                select(Resource)
                .where(Resource.id == resource_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one()
        )
        reservation = (
            db.session.execute(
                select(Reservation)
                .where(Reservation.id == reservation_id)
                .with_for_update()
                .execution_options(populate_existing=True)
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

        if reservation.status == "cancelled":
            db.session.rollback()
            raise AppError("Reservation is already cancelled", status_code=409, code="RESERVATION_ALREADY_CANCELLED")

        reservation.status = "cancelled"
        if allocation is not None and allocation.status != "released":
            release_allocation_inventory_in_tx(resource, allocation)

        create_notification(
            user.id,
            "reservation_cancelled",
            f"Reservation cancelled: {reservation.reference_code}",
            f"Your reservation on {resource.title} was cancelled and inventory has been restored.",
            entity_type="reservation",
            entity_id=str(reservation.id),
        )
        record_audit_log(
            user.id,
            "reservation.cancelled",
            "reservation",
            reservation.id,
            {"resource_id": str(resource.id), "reference_code": reservation.reference_code},
        )
        db.session.commit()
        notify_waitlist_on_release(resource.id)
        return reservation.to_dict()
    except AppError:
        raise
    except Exception:
        db.session.rollback()
        raise
