from datetime import datetime, timezone
from zoneinfo import ZoneInfo

IST_TZ = ZoneInfo("Asia/Kolkata")


def utcnow() -> datetime:
    """Return the current timezone-aware UTC datetime."""
    return datetime.now(timezone.utc)


def now_kolkata() -> datetime:
    """Return the current timezone-aware Asia/Kolkata datetime."""
    return datetime.now(IST_TZ)


def to_kolkata(dt: datetime | None) -> datetime | None:
    """Convert a datetime to Asia/Kolkata timezone (assuming UTC if naive)."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(IST_TZ)


def to_iso_utc(dt: datetime | None) -> str | None:
    """Serialize a datetime to ISO-8601 UTC string."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat()


def compute_event_display_status(
    base_status: str | None,
    event_date: datetime | None,
    end_date: datetime | None = None,
    now: datetime | None = None,
) -> str:
    """
    Derive display/lifecycle status for Event Booking items using Asia/Kolkata time:
    - Preserve non-active admin/provider states ('maintenance', 'inactive').
    - Return 'completed' when the event end time (or event_date when no end_date exists) has passed.
    - Return 'active' for ongoing or upcoming enabled events.
    """
    normalized = (base_status or "active").strip().lower()
    if normalized != "active":
        return normalized

    cutoff = end_date or event_date
    if cutoff is None:
        return "active"

    cutoff_ist = to_kolkata(cutoff)
    current_ist = to_kolkata(now) if now is not None else now_kolkata()
    if cutoff_ist <= current_ist:
        return "completed"
    return "active"


def get_effective_resource_status(resource, now: datetime | None = None) -> str:
    """Return effective lifecycle status for a Resource without altering non-event domains."""
    domain_slug = resource.domain.slug if resource.domain else None
    if domain_slug == "event_booking" and resource.event_detail is not None:
        return compute_event_display_status(
            resource.status,
            resource.event_detail.event_date,
            now=now,
        )
    return (resource.status or "active").strip().lower()
