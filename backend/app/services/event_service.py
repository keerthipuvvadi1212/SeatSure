import uuid
from sqlalchemy import delete, func, or_, select
from app.extensions import db
from app.middleware.auth import require_approved_provider
from app.models.booking import Booking
from app.models.domain import DomainCategory, Resource, ResourceAvailability
from app.models.domain_details import EventDetail
from app.models.event import Event
from app.models.hold import Hold
from app.models.user import User
from app.services.expiration_service import expire_stale_holds_for_event_in_tx, sweep_expired_holds
from app.services.reconcile_service import get_event_inventory_snapshot
from app.services.seed_service import ensure_base_seed_data
from app.services.sync_helper import sync_legacy_event_availability
from app.utils.errors import AppError
from app.utils.time import compute_event_display_status, now_kolkata, utcnow
from app.utils.validators import parse_iso_datetime, parse_positive_int, require_non_empty_string


def create_event(organizer: User, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    provider = require_approved_provider(organizer)

    name = require_non_empty_string(data.get("name"), "Event name", max_length=200)
    description = require_non_empty_string(data.get("description"), "Description", max_length=5000)
    location = require_non_empty_string(data.get("location"), "Location", max_length=255)
    event_date = parse_iso_datetime(data.get("event_date"), "event_date")
    if event_date <= utcnow():
        raise AppError("Event date must be in the future", status_code=400, code="INVALID_EVENT_DATE")

    capacity = parse_positive_int(data.get("capacity"), "capacity")
    event_type = str(data.get("event_type", "conference")).strip().lower() or "conference"
    ticket_category = str(data.get("ticket_category", "General")).strip()[:60] or "General"

    event = Event(
        organizer_id=organizer.id,
        name=name,
        description=description,
        location=location,
        event_date=event_date,
        capacity=capacity,
        remaining_seats=capacity,
    )
    db.session.add(event)
    db.session.flush()

    ensure_base_seed_data()
    ev_domain = db.session.execute(
        select(DomainCategory).where(DomainCategory.slug == "event_booking")
    ).scalar_one_or_none()
    if ev_domain is not None:
        mirrored_res = Resource(
            provider_id=provider.id,
            domain_id=ev_domain.id,
            title=name,
            description=description,
            location=location,
            allocation_strategy="quantity",
            status="active",
            legacy_event_id=event.id,
        )
        db.session.add(mirrored_res)
        db.session.flush()
        db.session.add(
            EventDetail(
                resource_id=mirrored_res.id,
                event_type=event_type,
                ticket_category=ticket_category,
                event_date=event_date,
            )
        )
        db.session.add(
            ResourceAvailability(
                resource_id=mirrored_res.id,
                total_capacity=capacity,
                remaining_capacity=capacity,
            )
        )

    try:
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    return event.to_dict()


def list_events(filters: dict | None = None) -> list[dict]:
    sweep_expired_holds()
    filters = filters or {}

    query = select(Event)

    search = (filters.get("search") or filters.get("q") or "").strip()
    if search:
        pattern = f"%{search}%"
        query = query.where(
            or_(
                Event.name.ilike(pattern),
                Event.description.ilike(pattern),
                Event.location.ilike(pattern),
            )
        )

    location = (filters.get("location") or "").strip()
    if location:
        query = query.where(Event.location.ilike(f"%{location}%"))

    availability = (filters.get("availability") or "").strip().lower()
    if availability == "available":
        query = query.where(Event.remaining_seats > 0)
    elif availability == "sold_out":
        query = query.where(Event.remaining_seats == 0)

    current_ist = now_kolkata()
    upcoming = (filters.get("upcoming") or "").strip().lower()
    if upcoming == "true":
        query = query.where(Event.event_date > current_ist)

    status_filter = (filters.get("status") or "").strip().lower()
    if status_filter == "active":
        query = query.where(Event.event_date > current_ist)
    elif status_filter == "completed":
        query = query.where(Event.event_date <= current_ist)

    query = query.order_by(Event.event_date.asc(), Event.created_at.desc())
    events = db.session.execute(query).scalars().all()
    return [event.to_dict() for event in events]


def get_event_detail(event_id: uuid.UUID) -> dict:
    snapshot = get_event_inventory_snapshot(event_id, expire_first=True)
    event = db.session.get(Event, event_id)
    if event is None:
        raise AppError("Event not found", status_code=404, code="EVENT_NOT_FOUND")
    payload = event.to_dict()
    payload.update(
        {
            "active_holds_seats": snapshot["active_holds_seats"],
            "active_holds_count": snapshot["active_holds_count"],
            "confirmed_bookings_seats": snapshot["confirmed_bookings_seats"],
            "confirmed_bookings_count": snapshot["confirmed_bookings_count"],
            "reconciled": snapshot["reconciled"],
        }
    )
    return payload


def update_event(organizer: User, event_id: uuid.UUID, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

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

        if event.organizer_id != organizer.id:
            db.session.rollback()
            raise AppError("You can only modify your own events", status_code=403, code="FORBIDDEN")

        expire_stale_holds_for_event_in_tx(event)

        if "name" in data:
            event.name = require_non_empty_string(data["name"], "Event name", max_length=200)
        if "description" in data:
            event.description = require_non_empty_string(data["description"], "Description", max_length=5000)
        if "location" in data:
            event.location = require_non_empty_string(data["location"], "Location", max_length=255)
        if "event_date" in data:
            new_date = parse_iso_datetime(data["event_date"], "event_date")
            if new_date <= utcnow():
                raise AppError("Event date must be in the future", status_code=400, code="INVALID_EVENT_DATE")
            event.event_date = new_date
        if "capacity" in data:
            new_capacity = parse_positive_int(data["capacity"], "capacity")
            allocated_seats = event.capacity - event.remaining_seats
            if new_capacity < allocated_seats:
                raise AppError(
                    f"Cannot reduce capacity below {allocated_seats} already held or booked seats",
                    status_code=409,
                    code="CAPACITY_BELOW_ALLOCATED",
                )
            event.capacity = new_capacity
            event.remaining_seats = new_capacity - allocated_seats

        sync_legacy_event_availability(event)
        db.session.commit()
        return event.to_dict()
    except Exception:
        db.session.rollback()
        raise


def delete_event(organizer: User, event_id: uuid.UUID) -> None:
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

        if event.organizer_id != organizer.id:
            db.session.rollback()
            raise AppError("You can only delete your own events", status_code=403, code="FORBIDDEN")

        expire_stale_holds_for_event_in_tx(event)

        active_holds_count = db.session.execute(
            select(func.count(Hold.id)).where(Hold.event_id == event_id, Hold.status == "active")
        ).scalar_one()
        if active_holds_count > 0:
            db.session.rollback()
            raise AppError(
                "Cannot delete an event that has active seat holds",
                status_code=409,
                code="EVENT_HAS_ACTIVE_HOLDS",
            )

        bookings_count = db.session.execute(
            select(func.count(Booking.id)).where(Booking.event_id == event_id)
        ).scalar_one()
        if bookings_count > 0:
            db.session.rollback()
            raise AppError(
                "Cannot delete an event with existing booking records",
                status_code=409,
                code="EVENT_HAS_BOOKINGS",
            )

        db.session.execute(delete(Hold).where(Hold.event_id == event_id))
        db.session.delete(event)
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise


def get_organizer_events(organizer: User) -> list[dict]:
    sweep_expired_holds()
    events = (
        db.session.execute(
            select(Event)
            .where(Event.organizer_id == organizer.id)
            .order_by(Event.event_date.asc(), Event.created_at.desc())
        )
        .scalars()
        .all()
    )

    result = []
    for event in events:
        snapshot = get_event_inventory_snapshot(event.id, expire_first=False)
        item = event.to_dict()
        item.update(
            {
                "active_holds_seats": snapshot["active_holds_seats"],
                "active_holds_count": snapshot["active_holds_count"],
                "confirmed_bookings_seats": snapshot["confirmed_bookings_seats"],
                "confirmed_bookings_count": snapshot["confirmed_bookings_count"],
                "reconciled": snapshot["reconciled"],
            }
        )
        result.append(item)
    return result


def get_organizer_dashboard(organizer: User) -> dict:
    events = get_organizer_events(organizer)

    total_capacity = sum(e["capacity"] for e in events)
    total_remaining = sum(e["remaining_seats"] for e in events)
    total_active_holds_seats = sum(e["active_holds_seats"] for e in events)
    total_confirmed_bookings_seats = sum(e["confirmed_bookings_seats"] for e in events)
    total_confirmed_bookings_count = sum(e["confirmed_bookings_count"] for e in events)
    upcoming_events_count = sum(1 for e in events if e.get("status") == "active")

    return {
        "summary": {
            "total_events": len(events),
            "upcoming_events": upcoming_events_count,
            "total_capacity": total_capacity,
            "total_remaining_seats": total_remaining,
            "total_active_holds_seats": total_active_holds_seats,
            "total_confirmed_bookings_seats": total_confirmed_bookings_seats,
            "total_confirmed_bookings_count": total_confirmed_bookings_count,
        },
        "events": events,
    }
