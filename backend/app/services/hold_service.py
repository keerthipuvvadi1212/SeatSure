import secrets
import uuid
from datetime import timedelta
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from app.extensions import db
from app.models.booking import Booking
from app.models.event import Event
from app.models.hold import Hold
from app.models.user import User
from app.services.expiration_service import expire_stale_holds_for_event, expire_stale_holds_for_event_in_tx
from app.services.notification_service import create_notification
from app.services.seat_map_service import auto_pick_available_seats_in_tx, validate_seat_labels_in_tx
from app.services.sync_helper import sync_legacy_event_availability
from app.utils.errors import AppError
from app.utils.time import utcnow
from app.utils.validators import parse_positive_int, require_non_empty_string


def create_hold(user: User, event_id: uuid.UUID, data: dict, ttl_seconds: int = 120) -> dict:
    """
    Atomically reserve seats for `event_id` using PostgreSQL row-level locking (SELECT ... FOR UPDATE).
    Enforces G1 (no overselling) and G2 (lazy expiration of stale holds).
    """
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    quantity = parse_positive_int(data.get("quantity"), "quantity")
    now = utcnow()

    try:
        event = (
            db.session.execute(
                select(Event)
                .where(Event.id == event_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one_or_none()
        )
        if event is None:
            db.session.rollback()
            raise AppError("Event not found", status_code=404, code="EVENT_NOT_FOUND")

        expire_stale_holds_for_event_in_tx(event, now=now)

        active_user_holds = db.session.execute(
            select(func.count(Hold.id)).where(
                Hold.user_id == user.id,
                Hold.event_id == event.id,
                Hold.status == "active",
            )
        ).scalar_one()
        if active_user_holds >= 5:
            db.session.rollback()
            raise AppError(
                "You have reached the maximum concurrent active holds (5) for this event.",
                status_code=429,
                code="HOLD_ABUSE_LIMIT",
            )

        if event.event_date <= now:
            db.session.rollback()
            raise AppError("Cannot hold seats for an event that has already started or ended", status_code=409, code="EVENT_ENDED")

        if event.remaining_seats < quantity:
            db.session.rollback()
            raise AppError(
                f"Insufficient seats available (requested {quantity}, available {event.remaining_seats})",
                status_code=409,
                code="INSUFFICIENT_SEATS",
            )

        raw_labels = data.get("seat_labels")
        if raw_labels is not None and not (isinstance(raw_labels, list) and len(raw_labels) == 0):
            seat_labels = validate_seat_labels_in_tx(
                event.id,
                event.capacity,
                raw_labels,
                quantity,
            )
        else:
            seat_labels = auto_pick_available_seats_in_tx(
                event.id,
                event.capacity,
                quantity,
                now=now,
            )

        event.remaining_seats -= quantity
        sync_legacy_event_availability(event)
        hold = Hold(
            user_id=user.id,
            event_id=event.id,
            quantity=quantity,
            seat_labels=seat_labels,
            status="active",
            expires_at=now + timedelta(seconds=ttl_seconds),
        )
        db.session.add(hold)
        db.session.commit()
        return hold.to_dict()
    except AppError:
        raise
    except Exception:
        db.session.rollback()
        raise


def list_user_holds(user: User, status_filter: str | None = None) -> list[dict]:
    now = utcnow()
    stale_event_ids = (
        db.session.execute(
            select(Hold.event_id)
            .where(Hold.user_id == user.id, Hold.status == "active", Hold.expires_at <= now)
            .distinct()
            .order_by(Hold.event_id)
        )
        .scalars()
        .all()
    )
    db.session.rollback()

    for ev_id in stale_event_ids:
        expire_stale_holds_for_event(ev_id)

    query = select(Hold).where(Hold.user_id == user.id)
    if status_filter:
        query = query.where(Hold.status == status_filter.strip().lower())
    query = query.order_by(Hold.created_at.desc())

    holds = db.session.execute(query).scalars().all()
    return [hold.to_dict() for hold in holds]


def get_user_hold(user: User, hold_id: uuid.UUID) -> dict:
    hold = db.session.get(Hold, hold_id)
    if hold is None:
        raise AppError("Hold not found", status_code=404, code="HOLD_NOT_FOUND")
    if hold.user_id != user.id:
        raise AppError("You are not authorized to access this hold", status_code=403, code="FORBIDDEN")

    if hold.status == "active" and hold.expires_at <= utcnow():
        event_id = hold.event_id
        db.session.rollback()
        expire_stale_holds_for_event(event_id)
        hold = db.session.get(Hold, hold_id)

    return hold.to_dict()


def confirm_hold(user: User, hold_id: uuid.UUID, idempotency_key: str) -> tuple[dict, bool]:
    """
    Convert an active hold into a confirmed booking atomically and idempotently (G3).
    Follows strict lock ordering: Event FOR UPDATE -> Hold FOR UPDATE.
    """
    cleaned_key = require_non_empty_string(idempotency_key, "idempotency_key", max_length=128)
    now = utcnow()

    hold_meta = db.session.get(Hold, hold_id)
    if hold_meta is None:
        raise AppError("Hold not found", status_code=404, code="HOLD_NOT_FOUND")
    if hold_meta.user_id != user.id:
        raise AppError("You are not authorized to confirm this hold", status_code=403, code="FORBIDDEN")

    event_id = hold_meta.event_id

    try:
        event = (
            db.session.execute(
                select(Event)
                .where(Event.id == event_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one()
        )
        hold = (
            db.session.execute(
                select(Hold)
                .where(Hold.id == hold_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one()
        )

        # Check idempotency key within user scope inside the transaction lock
        existing_by_key = (
            db.session.execute(
                select(Booking)
                .where(Booking.user_id == user.id, Booking.idempotency_key == cleaned_key)
                .execution_options(populate_existing=True)
            )
            .scalar_one_or_none()
        )
        if existing_by_key is not None:
            if existing_by_key.hold_id == hold.id:
                result = existing_by_key.to_dict()
                db.session.rollback()
                return result, True
            db.session.rollback()
            raise AppError(
                "Idempotency key has already been used for a different hold",
                status_code=409,
                code="IDEMPOTENCY_KEY_REUSED",
            )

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
                event.remaining_seats += hold.quantity
                sync_legacy_event_availability(event)
                db.session.commit()
            else:
                db.session.rollback()
            raise AppError("Hold has expired and cannot be confirmed", status_code=409, code="HOLD_EXPIRED")

        hold.status = "confirmed"
        booking = Booking(
            user_id=user.id,
            event_id=event.id,
            hold_id=hold.id,
            quantity=hold.quantity,
            seat_labels=hold.seat_labels,
            idempotency_key=cleaned_key,
            status="confirmed",
            checkin_token=secrets.token_urlsafe(24),
        )
        db.session.add(booking)
        db.session.flush()
        create_notification(
            user.id,
            "reservation_confirmed",
            f"Booking confirmed: {booking.reference_code}",
            f"Your {booking.quantity} seat(s) for {event.name} are confirmed.",
            entity_type="booking",
            entity_id=str(booking.id),
        )
        db.session.commit()
        return booking.to_dict(), False

    except IntegrityError:
        db.session.rollback()
        existing = (
            db.session.execute(
                select(Booking).where(Booking.user_id == user.id, Booking.idempotency_key == cleaned_key)
            )
            .scalar_one_or_none()
        )
        if existing is not None and existing.hold_id == hold_id:
            return existing.to_dict(), True
        raise AppError("Hold confirmation conflict occurred", status_code=409, code="CONFIRMATION_CONFLICT")
    except AppError:
        raise
    except Exception:
        db.session.rollback()
        raise


def cancel_hold(user: User, hold_id: uuid.UUID) -> dict:
    """
    Cancel an active hold and restore its seat inventory exactly once.
    """
    now = utcnow()
    hold_meta = db.session.get(Hold, hold_id)
    if hold_meta is None:
        raise AppError("Hold not found", status_code=404, code="HOLD_NOT_FOUND")
    if hold_meta.user_id != user.id:
        raise AppError("You are not authorized to cancel this hold", status_code=403, code="FORBIDDEN")

    event_id = hold_meta.event_id

    try:
        event = (
            db.session.execute(
                select(Event)
                .where(Event.id == event_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one()
        )
        hold = (
            db.session.execute(
                select(Hold)
                .where(Hold.id == hold_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one()
        )

        if hold.status == "cancelled":
            db.session.rollback()
            raise AppError("Hold is already cancelled", status_code=409, code="HOLD_ALREADY_CANCELLED")
        if hold.status == "confirmed":
            db.session.rollback()
            raise AppError(
                "Hold is already confirmed; cancel the booking instead",
                status_code=409,
                code="HOLD_ALREADY_CONFIRMED",
            )
        if hold.status == "expired" or (hold.status == "active" and hold.expires_at <= now):
            if hold.status == "active":
                hold.status = "expired"
                event.remaining_seats += hold.quantity
                sync_legacy_event_availability(event)
                db.session.commit()
            else:
                db.session.rollback()
            raise AppError("Hold has already expired", status_code=409, code="HOLD_EXPIRED")

        hold.status = "cancelled"
        event.remaining_seats += hold.quantity
        sync_legacy_event_availability(event)
        db.session.commit()
        return hold.to_dict()
    except AppError:
        raise
    except Exception:
        db.session.rollback()
        raise
