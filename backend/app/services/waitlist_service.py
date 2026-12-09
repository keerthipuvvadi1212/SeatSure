import uuid
from datetime import timedelta
from sqlalchemy import select
from app.extensions import db
from app.models.domain import Resource
from app.models.innovations import WaitlistEntry
from app.models.user import User
from app.services.audit_service import record_audit_log
from app.services.notification_service import create_notification
from app.services.reservation_engine.hold_engine import create_resource_hold
from app.utils.errors import AppError
from app.utils.time import utcnow
from app.utils.validators import parse_iso_datetime, parse_positive_int


def join_waitlist(user: User, resource_id: uuid.UUID, data: dict) -> dict:
    if not isinstance(data, dict):
        data = {}
    resource = db.session.get(Resource, resource_id)
    if resource is None:
        raise AppError("Resource not found", status_code=404, code="RESOURCE_NOT_FOUND")

    qty = parse_positive_int(data.get("requested_quantity", 1), "requested_quantity")
    slot_start = parse_iso_datetime(data["slot_start"], "slot_start") if data.get("slot_start") else None
    slot_end = parse_iso_datetime(data["slot_end"], "slot_end") if data.get("slot_end") else None
    if (slot_start and not slot_end) or (slot_end and not slot_start):
        raise AppError("Both slot_start and slot_end must be provided together", status_code=400, code="VALIDATION_ERROR")
    if slot_start and slot_end and slot_end <= slot_start:
        raise AppError("slot_end must be after slot_start", status_code=400, code="INVALID_TIME_WINDOW")

    existing = (
        db.session.execute(
            select(WaitlistEntry).where(
                WaitlistEntry.user_id == user.id,
                WaitlistEntry.resource_id == resource_id,
                WaitlistEntry.status.in_(["waiting", "offered"]),
            )
        )
        .scalar_one_or_none()
    )
    if existing is not None:
        raise AppError("You are already on the waitlist for this resource", status_code=409, code="WAITLIST_DUPLICATE")

    entry = WaitlistEntry(
        user_id=user.id,
        resource_id=resource_id,
        requested_quantity=qty,
        slot_start=slot_start,
        slot_end=slot_end,
        priority_score=int(data.get("priority_score", 100)),
        status="waiting",
    )
    db.session.add(entry)
    record_audit_log(user.id, "waitlist.joined", "waitlist", entry.id, {"resource_id": str(resource_id), "qty": qty})
    db.session.commit()
    return entry.to_dict()


def list_user_waitlist(user: User) -> list[dict]:
    now = utcnow()
    entries = (
        db.session.execute(
            select(WaitlistEntry)
            .where(WaitlistEntry.user_id == user.id)
            .order_by(WaitlistEntry.created_at.desc())
        )
        .scalars()
        .all()
    )
    changed = False
    for e in entries:
        if e.status == "offered" and e.expires_at and e.expires_at <= now:
            e.status = "expired"
            changed = True
    if changed:
        db.session.commit()
    return [e.to_dict() for e in entries]


def cancel_waitlist_entry(user: User, entry_id: uuid.UUID) -> dict:
    entry = db.session.get(WaitlistEntry, entry_id)
    if entry is None:
        raise AppError("Waitlist entry not found", status_code=404, code="WAITLIST_NOT_FOUND")
    if entry.user_id != user.id:
        raise AppError("You can only cancel your own waitlist entry", status_code=403, code="FORBIDDEN")
    if entry.status in {"cancelled", "fulfilled"}:
        raise AppError("Waitlist entry is already closed", status_code=409, code="WAITLIST_CLOSED")

    entry.status = "cancelled"
    db.session.commit()
    return entry.to_dict()


def notify_waitlist_on_release(resource_id: uuid.UUID) -> int:
    """
    When inventory is released on `resource_id`, promote top waiting entry to `offered`
    with a 15-minute claim window and notify the user.
    """
    now = utcnow()
    resource = db.session.get(Resource, resource_id)
    if resource is None or resource.status != "active":
        return 0

    candidates = (
        db.session.execute(
            select(WaitlistEntry)
            .where(
                WaitlistEntry.resource_id == resource_id,
                WaitlistEntry.status == "waiting",
            )
            .order_by(WaitlistEntry.priority_score.desc(), WaitlistEntry.created_at.asc())
            .with_for_update(skip_locked=True)
            .limit(1)
        )
        .scalars()
        .all()
    )
    offered = 0
    for entry in candidates:
        entry.status = "offered"
        entry.expires_at = now + timedelta(minutes=15)
        create_notification(
            entry.user_id,
            "waitlist_available",
            f"Spot available: {resource.title}",
            f"Inventory opened up for {resource.title}. Claim your waitlist offer within 15 minutes.",
            entity_type="waitlist",
            entity_id=str(entry.id),
        )
        offered += 1

    if offered > 0:
        db.session.commit()
    return offered


def claim_waitlist_offer(user: User, entry_id: uuid.UUID, extra_data: dict | None = None) -> dict:
    entry = db.session.get(WaitlistEntry, entry_id)
    if entry is None:
        raise AppError("Waitlist entry not found", status_code=404, code="WAITLIST_NOT_FOUND")
    if entry.user_id != user.id:
        raise AppError("You are not authorized to claim this waitlist offer", status_code=403, code="FORBIDDEN")
    if entry.status != "offered":
        raise AppError("This waitlist entry does not have an active offer", status_code=409, code="WAITLIST_NOT_OFFERED")
    if entry.expires_at and entry.expires_at <= utcnow():
        entry.status = "expired"
        db.session.commit()
        raise AppError("This waitlist offer has expired", status_code=409, code="WAITLIST_EXPIRED")

    hold_payload = dict(extra_data or {})
    hold_payload.setdefault("quantity", entry.requested_quantity)
    if entry.slot_start and entry.slot_end:
        hold_payload.setdefault("slot_start", entry.slot_start.isoformat())
        hold_payload.setdefault("slot_end", entry.slot_end.isoformat())

    hold = create_resource_hold(user, entry.resource_id, hold_payload)
    entry.status = "fulfilled"
    entry.offered_hold_id = uuid.UUID(hold["id"])
    db.session.commit()
    return {"waitlist": entry.to_dict(), "hold": hold}
