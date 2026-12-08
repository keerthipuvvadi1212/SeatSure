import uuid
from datetime import datetime
from sqlalchemy import select
from app.extensions import db
from app.models.event import Event
from app.models.hold import Hold
from app.services.sync_helper import sync_legacy_event_availability
from app.utils.time import utcnow


def expire_stale_holds_for_event_in_tx(event: Event, now: datetime | None = None) -> int:
    """
    Expire stale active holds for an already-locked Event within the current transaction.
    Caller MUST hold a FOR UPDATE lock on `event`.
    Returns total seats released.
    """
    current_time = now or utcnow()
    stale_holds = (
        db.session.execute(
            select(Hold)
            .where(
                Hold.event_id == event.id,
                Hold.status == "active",
                Hold.expires_at <= current_time,
            )
            .order_by(Hold.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        .scalars()
        .all()
    )

    freed_seats = 0
    for hold in stale_holds:
        hold.status = "expired"
        freed_seats += hold.quantity

    if freed_seats > 0:
        event.remaining_seats += freed_seats
        sync_legacy_event_availability(event)

    return freed_seats


def expire_stale_holds_for_event(event_id: uuid.UUID) -> int:
    """Lock the event row, expire its stale active holds, and commit once."""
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
            return 0

        freed = expire_stale_holds_for_event_in_tx(event)
        db.session.commit()
        return freed
    except Exception:
        db.session.rollback()
        raise


def sweep_expired_holds() -> int:
    """
    Find all events that currently have expired active holds and process each event
    in a separate row-locked transaction (ordered by event_id to avoid deadlocks).
    """
    now = utcnow()
    event_ids = (
        db.session.execute(
            select(Hold.event_id)
            .where(Hold.status == "active", Hold.expires_at <= now)
            .distinct()
            .order_by(Hold.event_id)
        )
        .scalars()
        .all()
    )
    db.session.rollback()

    total_freed = 0
    for event_id in event_ids:
        total_freed += expire_stale_holds_for_event(event_id)
    return total_freed
