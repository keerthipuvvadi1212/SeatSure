import uuid
from sqlalchemy import select
from app.extensions import db
from app.models.booking import Booking
from app.models.event import Event
from app.models.user import User
from app.services.notification_service import create_notification
from app.services.sync_helper import sync_legacy_event_availability
from app.utils.errors import AppError


def list_user_bookings(user: User, status_filter: str | None = None) -> list[dict]:
    query = select(Booking).where(Booking.user_id == user.id)
    if status_filter:
        query = query.where(Booking.status == status_filter.strip().lower())
    query = query.order_by(Booking.created_at.desc())

    bookings = db.session.execute(query).scalars().all()
    return [booking.to_dict() for booking in bookings]


def get_user_booking(user: User, booking_id: uuid.UUID) -> dict:
    booking = db.session.get(Booking, booking_id)
    if booking is None:
        raise AppError("Booking not found", status_code=404, code="BOOKING_NOT_FOUND")
    if booking.user_id != user.id:
        raise AppError("You are not authorized to access this booking", status_code=403, code="FORBIDDEN")
    return booking.to_dict()


def cancel_booking(user: User, booking_id: uuid.UUID) -> dict:
    """
    Cancel a confirmed booking and restore seat inventory exactly once.
    Locks Event first, then Booking.
    """
    booking_meta = db.session.get(Booking, booking_id)
    if booking_meta is None:
        raise AppError("Booking not found", status_code=404, code="BOOKING_NOT_FOUND")
    if booking_meta.user_id != user.id:
        raise AppError("You are not authorized to cancel this booking", status_code=403, code="FORBIDDEN")

    event_id = booking_meta.event_id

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
        booking = (
            db.session.execute(
                select(Booking)
                .where(Booking.id == booking_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one()
        )

        if booking.status == "cancelled":
            db.session.rollback()
            raise AppError("Booking is already cancelled", status_code=409, code="BOOKING_ALREADY_CANCELLED")

        booking.status = "cancelled"
        event.remaining_seats += booking.quantity
        sync_legacy_event_availability(event)
        create_notification(
            user.id,
            "reservation_cancelled",
            f"Booking cancelled: {booking.reference_code}",
            f"Your booking for {event.name} was cancelled and {booking.quantity} seat(s) were restored.",
            entity_type="booking",
            entity_id=str(booking.id),
        )
        db.session.commit()
        return booking.to_dict()
    except AppError:
        raise
    except Exception:
        db.session.rollback()
        raise
