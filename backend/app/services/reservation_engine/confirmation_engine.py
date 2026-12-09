import secrets
import uuid
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from app.extensions import db
from app.models.domain import Resource
from app.models.reservation import (
    IdempotencyRecord,
    Reservation,
    ResourceAllocation,
    ResourceHold,
)
from app.models.user import User
from app.services.audit_service import record_audit_log
from app.services.notification_service import create_notification
from app.services.reservation_engine.expiration_engine import release_allocation_inventory_in_tx
from app.utils.errors import AppError
from app.utils.time import utcnow
from app.utils.validators import require_non_empty_string

CONFIRM_OPERATION = "confirm_resource_hold"


def confirm_resource_hold(user: User, hold_id: uuid.UUID, idempotency_key: str) -> tuple[dict, bool]:
    """
    Idempotently confirm a multi-domain resource hold into a Reservation (G3).
    Follows strict lock ordering: Resource -> ResourceHold -> ResourceAllocation.
    """
    cleaned_key = require_non_empty_string(idempotency_key, "idempotency_key", max_length=128)
    now = utcnow()

    hold_meta = db.session.get(ResourceHold, hold_id)
    if hold_meta is None:
        raise AppError("Hold not found", status_code=404, code="HOLD_NOT_FOUND")
    if hold_meta.user_id != user.id:
        raise AppError("You are not authorized to confirm this hold", status_code=403, code="FORBIDDEN")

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

        # 1. Check idempotency record + existing reservation under lock
        idem = (
            db.session.execute(
                select(IdempotencyRecord)
                .where(
                    IdempotencyRecord.user_id == user.id,
                    IdempotencyRecord.operation == CONFIRM_OPERATION,
                    IdempotencyRecord.idempotency_key == cleaned_key,
                )
                .execution_options(populate_existing=True)
            )
            .scalar_one_or_none()
        )
        if idem is not None:
            if idem.target_id == hold.id:
                existing_res = (
                    db.session.execute(
                        select(Reservation).where(Reservation.hold_id == hold.id)
                    )
                    .scalar_one_or_none()
                )
                payload = existing_res.to_dict() if existing_res else idem.response_payload
                db.session.rollback()
                return payload, True
            db.session.rollback()
            raise AppError(
                "Idempotency key has already been used for a different hold",
                status_code=409,
                code="IDEMPOTENCY_KEY_REUSED",
            )

        existing_by_key = (
            db.session.execute(
                select(Reservation)
                .where(Reservation.user_id == user.id, Reservation.idempotency_key == cleaned_key)
                .execution_options(populate_existing=True)
            )
            .scalar_one_or_none()
        )
        if existing_by_key is not None:
            if existing_by_key.hold_id == hold.id:
                payload = existing_by_key.to_dict()
                db.session.rollback()
                return payload, True
            db.session.rollback()
            raise AppError(
                "Idempotency key has already been used for a different hold",
                status_code=409,
                code="IDEMPOTENCY_KEY_REUSED",
            )

        # 2. Validate hold status & expiration
        if hold.status == "confirmed":
            db.session.rollback()
            raise AppError(
                "Hold has already been confirmed with a different idempotency key",
                status_code=409,
                code="HOLD_ALREADY_CONFIRMED",
            )
        if hold.status == "cancelled":
            db.session.rollback()
            raise AppError("Cancelled hold cannot be confirmed", status_code=409, code="HOLD_CANCELLED")
        if hold.status == "expired" or (hold.status == "active" and hold.expires_at <= now):
            if hold.status == "active":
                hold.status = "expired"
                if allocation is not None and allocation.status != "released":
                    release_allocation_inventory_in_tx(resource, allocation)
                record_audit_log(
                    user.id,
                    "hold.expired",
                    "resource_hold",
                    hold.id,
                    {"resource_id": str(resource.id), "reason": "confirm_attempted_after_ttl"},
                )
                db.session.commit()
            else:
                db.session.rollback()
            raise AppError("Hold has expired and cannot be confirmed", status_code=409, code="HOLD_EXPIRED")

        # 3. Convert hold -> reservation atomically without re-consuming inventory
        hold.status = "confirmed"
        needs_approval = bool(resource.requires_approval)
        approval_state = "pending_approval" if needs_approval else "approved"
        checkin_token = None if needs_approval else secrets.token_urlsafe(24)

        reservation = Reservation(
            user_id=user.id,
            resource_id=resource.id,
            unit_id=hold.unit_id,
            hold_id=hold.id,
            quantity=hold.quantity,
            slot_start=hold.slot_start,
            slot_end=hold.slot_end,
            metadata_json=hold.metadata_json or {},
            idempotency_key=cleaned_key,
            status="confirmed",
            approval_status=approval_state,
            checkin_token=checkin_token,
        )
        db.session.add(reservation)
        db.session.flush()

        if allocation is not None:
            allocation.status = "confirmed"
            allocation.reservation_id = reservation.id

        res_dict = reservation.to_dict()
        db.session.add(
            IdempotencyRecord(
                user_id=user.id,
                operation=CONFIRM_OPERATION,
                idempotency_key=cleaned_key,
                target_id=hold.id,
                status_code=200,
                response_payload=res_dict,
            )
        )
        create_notification(
            user.id,
            "reservation_confirmed",
            f"Reservation confirmed: {reservation.reference_code}",
            (
                f"Your reservation for {resource.title} is awaiting provider approval."
                if needs_approval
                else f"Your reservation for {resource.title} is confirmed (Ref: {reservation.reference_code})."
            ),
            entity_type="reservation",
            entity_id=str(reservation.id),
        )
        if needs_approval and resource.provider and resource.provider.user_id:
            create_notification(
                resource.provider.user_id,
                "approval_requested",
                f"Approval requested: {reservation.reference_code}",
                f"{user.full_name} requested approval for {resource.title}.",
                entity_type="reservation",
                entity_id=str(reservation.id),
            )
        record_audit_log(
            user.id,
            "reservation.confirmed",
            "reservation",
            reservation.id,
            {"resource_id": str(resource.id), "reference_code": reservation.reference_code, "approval_status": approval_state},
        )
        db.session.commit()
        return res_dict, False

    except IntegrityError:
        db.session.rollback()
        existing = (
            db.session.execute(
                select(Reservation).where(
                    Reservation.user_id == user.id,
                    Reservation.idempotency_key == cleaned_key,
                )
            )
            .scalar_one_or_none()
        )
        if existing is not None and existing.hold_id == hold_id:
            return existing.to_dict(), True
        raise AppError("Reservation confirmation conflict occurred", status_code=409, code="CONFIRMATION_CONFLICT")
    except AppError:
        raise
    except Exception:
        db.session.rollback()
        raise
