import uuid
from sqlalchemy import func, select
from app.extensions import db
from app.models.booking import Booking
from app.models.event import Event
from app.models.hold import Hold
from app.services.expiration_service import expire_stale_holds_for_event
from app.utils.errors import AppError


def get_event_inventory_snapshot(event_id: uuid.UUID, expire_first: bool = True) -> dict:
    """
    Compute live seat inventory and verify G5 reconciliation invariant:
    remaining_seats == capacity - active_holds - confirmed_bookings
    """
    if expire_first:
        expire_stale_holds_for_event(event_id)

    event = db.session.get(Event, event_id)
    if event is None:
        raise AppError("Event not found", status_code=404, code="EVENT_NOT_FOUND")

    active_holds_seats = (
        db.session.execute(
            select(func.coalesce(func.sum(Hold.quantity), 0)).where(
                Hold.event_id == event_id,
                Hold.status == "active",
            )
        ).scalar_one()
    )
    active_holds_count = (
        db.session.execute(
            select(func.count(Hold.id)).where(
                Hold.event_id == event_id,
                Hold.status == "active",
            )
        ).scalar_one()
    )
    confirmed_bookings_seats = (
        db.session.execute(
            select(func.coalesce(func.sum(Booking.quantity), 0)).where(
                Booking.event_id == event_id,
                Booking.status == "confirmed",
            )
        ).scalar_one()
    )
    confirmed_bookings_count = (
        db.session.execute(
            select(func.count(Booking.id)).where(
                Booking.event_id == event_id,
                Booking.status == "confirmed",
            )
        ).scalar_one()
    )

    expected_remaining = event.capacity - int(active_holds_seats) - int(confirmed_bookings_seats)
    reconciled = event.remaining_seats == expected_remaining

    return {
        "event_id": str(event.id),
        "capacity": event.capacity,
        "remaining_seats": event.remaining_seats,
        "available_seats": event.remaining_seats,
        "active_holds_seats": int(active_holds_seats),
        "active_holds_count": int(active_holds_count),
        "confirmed_bookings_seats": int(confirmed_bookings_seats),
        "confirmed_bookings_count": int(confirmed_bookings_count),
        "expected_remaining_seats": expected_remaining,
        "is_sold_out": event.remaining_seats == 0,
        "reconciled": reconciled,
    }
