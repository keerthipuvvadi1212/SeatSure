import math
import uuid
from sqlalchemy import func, select
from app.extensions import db
from app.models.booking import Booking
from app.models.domain import Resource, ResourceAvailability
from app.models.event import Event
from app.models.hold import Hold
from app.models.reservation import Reservation, ResourceHold
from app.services.expiration_service import expire_stale_holds_for_event
from app.services.reservation_engine.expiration_engine import expire_stale_resource_holds
from app.utils.errors import AppError
from app.utils.time import to_iso_utc, utcnow


def _row_name(idx: int) -> str:
    if idx < 26:
        return chr(ord("A") + idx)
    return f"R{idx + 1}"


def build_seat_catalog(capacity: int) -> list[dict]:
    cols = min(10, max(1, capacity))
    total_rows = math.ceil(capacity / cols)
    seats = []
    created = 0

    for r_idx in range(total_rows):
        row_label = _row_name(r_idx)
        row_count = min(cols, capacity - created)
        for c_idx in range(1, row_count + 1):
            label = f"{row_label}{c_idx}"
            if r_idx == 0 or r_idx < max(1, total_rows // 4):
                zone = "front"
            elif total_rows > 1 and r_idx == total_rows - 1:
                zone = "last_row"
            elif c_idx == 1 or c_idx == row_count:
                zone = "corner"
            else:
                zone = "center"

            is_aisle = (
                c_idx == 1
                or c_idx == row_count
                or (row_count >= 6 and c_idx in (row_count // 2, row_count // 2 + 1))
            )
            is_premium = r_idx < max(1, total_rows // 3) and zone != "corner"
            is_accessible = (r_idx == 0 or r_idx == total_rows - 1) and c_idx <= 2

            seats.append(
                {
                    "label": label,
                    "row": row_label,
                    "number": c_idx,
                    "zone": zone,
                    "is_aisle": is_aisle,
                    "is_premium": is_premium,
                    "is_accessible": is_accessible,
                }
            )
            created += 1

    return seats


def get_claimed_seat_sets_in_tx(
    event_id: uuid.UUID,
    now=None,
    capacity: int | None = None,
) -> tuple[set[str], set[str], int, int]:
    current_time = now or utcnow()
    explicit_held: set[str] = set()
    explicit_booked: set[str] = set()

    active_holds = db.session.execute(
        select(Hold.seat_labels, Hold.quantity).where(
            Hold.event_id == event_id,
            Hold.status == "active",
            Hold.expires_at > current_time,
        )
    ).all()
    legacy_held_qty = 0
    for labels, qty in active_holds:
        legacy_held_qty += int(qty or 0)
        if isinstance(labels, list):
            explicit_held.update(str(s).upper() for s in labels)

    confirmed_bookings = db.session.execute(
        select(Booking.seat_labels, Booking.quantity).where(
            Booking.event_id == event_id, Booking.status == "confirmed"
        )
    ).all()
    legacy_booked_qty = 0
    for labels, qty in confirmed_bookings:
        legacy_booked_qty += int(qty or 0)
        if isinstance(labels, list):
            explicit_booked.update(str(s).upper() for s in labels)

    res_held_qty = 0
    res_booked_qty = 0
    linked_res = db.session.execute(
        select(Resource.id).where(Resource.legacy_event_id == event_id)
    ).scalar_one_or_none()
    if linked_res is not None:
        r_holds = db.session.execute(
            select(ResourceHold.metadata_json, ResourceHold.quantity).where(
                ResourceHold.resource_id == linked_res,
                ResourceHold.status == "active",
                ResourceHold.expires_at > current_time,
            )
        ).all()
        for meta, qty in r_holds:
            res_held_qty += int(qty or 0)
            if isinstance(meta, dict) and isinstance(meta.get("seat_labels"), list):
                explicit_held.update(str(s).upper() for s in meta["seat_labels"])

        r_resv = db.session.execute(
            select(Reservation.metadata_json, Reservation.quantity).where(
                Reservation.resource_id == linked_res,
                Reservation.status == "confirmed",
            )
        ).all()
        for meta, qty in r_resv:
            res_booked_qty += int(qty or 0)
            if isinstance(meta, dict) and isinstance(meta.get("seat_labels"), list):
                explicit_booked.update(str(s).upper() for s in meta["seat_labels"])

    total_held_qty = legacy_held_qty + res_held_qty
    total_booked_qty = legacy_booked_qty + res_booked_qty

    booked_seats = set(explicit_booked)
    held_seats = set(explicit_held) - booked_seats

    # Deterministically assign seats for quantity-only holds/bookings without explicit seat_labels
    # so every persisted booked or held seat is consistently reflected in the seat map.
    unlabeled_booked = max(0, total_booked_qty - len(booked_seats))
    unlabeled_held = max(0, total_held_qty - len(held_seats))
    if (unlabeled_booked > 0 or unlabeled_held > 0) and capacity is not None:
        catalog = build_seat_catalog(capacity)
        for seat in catalog:
            if unlabeled_booked <= 0:
                break
            lbl = seat["label"]
            if lbl not in booked_seats and lbl not in held_seats:
                booked_seats.add(lbl)
                unlabeled_booked -= 1
        for seat in catalog:
            if unlabeled_held <= 0:
                break
            lbl = seat["label"]
            if lbl not in booked_seats and lbl not in held_seats:
                held_seats.add(lbl)
                unlabeled_held -= 1

    return held_seats, booked_seats, total_held_qty, total_booked_qty


def auto_pick_available_seats_in_tx(event_id: uuid.UUID, capacity: int, quantity: int, now=None) -> list[str]:
    """Select the next `quantity` available seat labels deterministically inside a locked transaction."""
    held_seats, booked_seats, _, _ = get_claimed_seat_sets_in_tx(event_id, now=now, capacity=capacity)
    taken = held_seats | booked_seats
    picked = [
        seat["label"]
        for seat in build_seat_catalog(capacity)
        if seat["label"] not in taken
    ][:quantity]
    return picked


def validate_seat_labels_in_tx(
    event_id: uuid.UUID,
    capacity: int,
    raw_seat_labels,
    quantity: int,
) -> list[str] | None:
    if raw_seat_labels is None:
        return None
    if not isinstance(raw_seat_labels, list):
        raise AppError("seat_labels must be a list of seat identifiers", status_code=400, code="INVALID_SEATS")

    cleaned = [str(s).strip().upper() for s in raw_seat_labels if str(s).strip()]
    if len(cleaned) != quantity:
        raise AppError(
            f"Selected seat count ({len(cleaned)}) must match requested quantity ({quantity})",
            status_code=400,
            code="SEAT_QUANTITY_MISMATCH",
        )
    if len(set(cleaned)) != len(cleaned):
        raise AppError("Duplicate seat labels in selection", status_code=400, code="DUPLICATE_SEATS")

    valid_labels = {s["label"] for s in build_seat_catalog(capacity)}
    invalid = [s for s in cleaned if s not in valid_labels]
    if invalid:
        raise AppError(f"Invalid seat label(s): {', '.join(invalid)}", status_code=400, code="INVALID_SEATS")

    held_seats, booked_seats, _, _ = get_claimed_seat_sets_in_tx(event_id, capacity=capacity)
    taken = [s for s in cleaned if s in held_seats or s in booked_seats]
    if taken:
        raise AppError(
            f"Seat(s) already held or booked: {', '.join(taken)}",
            status_code=409,
            code="SEAT_ALREADY_TAKEN",
        )

    return cleaned


def get_event_seat_map(event_id: uuid.UUID) -> dict:
    # Lazily expire both legacy event holds AND multi-domain resource holds before computing state
    expire_stale_holds_for_event(event_id)
    linked_res_id = db.session.execute(
        select(Resource.id).where(Resource.legacy_event_id == event_id)
    ).scalar_one_or_none()
    if linked_res_id is not None:
        expire_stale_resource_holds(linked_res_id)

    event = db.session.get(Event, event_id)
    if event is None:
        raise AppError("Event not found", status_code=404, code="EVENT_NOT_FOUND")

    now = utcnow()
    total_seats = int(event.capacity)
    held_seats, booked_seats, held_count, booked_count = get_claimed_seat_sets_in_tx(
        event_id, now=now, capacity=total_seats
    )
    available_count = max(0, total_seats - held_count - booked_count)

    catalog = build_seat_catalog(total_seats)
    for seat in catalog:
        if seat["label"] in booked_seats:
            seat["state"] = "booked"
        elif seat["label"] in held_seats:
            seat["state"] = "held"
        else:
            seat["state"] = "available"

    return {
        "event_id": str(event.id),
        "capacity": total_seats,
        "remaining_seats": available_count,
        "summary": {
            "total_seats": total_seats,
            "available_seats": available_count,
            "held_seats": held_count,
            "booked_seats": booked_count,
            "remaining_seats": available_count,
            "checked_at": to_iso_utc(now),
        },
        "seats": catalog,
    }
