from sqlalchemy import select
from app.extensions import db
from app.models.domain import Resource, ResourceAvailability
from app.models.event import Event
from app.utils.time import utcnow


def sync_legacy_event_availability(event: Event) -> None:
    """Keep mirrored ResourceAvailability synchronized when a legacy Event's remaining_seats changes."""
    res = db.session.execute(
        select(Resource).where(Resource.legacy_event_id == event.id)
    ).scalar_one_or_none()
    if res is not None and res.availability is not None:
        res.availability.total_capacity = event.capacity
        res.availability.remaining_capacity = event.remaining_seats
        res.availability.updated_at = utcnow()
