import uuid
from sqlalchemy import or_, select
from app.extensions import db
from app.models.innovations import GroupParticipant, GroupReservation
from app.models.reservation import ResourceHold
from app.models.user import User
from app.services.audit_service import record_audit_log
from app.services.notification_service import create_notification
from app.services.reservation_engine.cancellation_engine import cancel_resource_hold
from app.services.reservation_engine.confirmation_engine import confirm_resource_hold
from app.services.reservation_engine.hold_engine import create_resource_hold
from app.utils.errors import AppError
from app.utils.time import utcnow
from app.utils.validators import parse_positive_int, parse_uuid, require_non_empty_string, validate_email


def create_group_reservation(creator: User, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    resource_id = parse_uuid(data.get("resource_id"), "resource_id")
    group_name = require_non_empty_string(data.get("group_name"), "group_name", max_length=160)
    total_seats = parse_positive_int(data.get("total_seats", 2), "total_seats")

    raw_invites = data.get("participant_emails") or []
    if not isinstance(raw_invites, list):
        raise AppError("participant_emails must be a list", status_code=400, code="VALIDATION_ERROR")

    unique_emails = []
    seen = {creator.email.lower()}
    for item in raw_invites:
        cleaned = validate_email(item)
        if cleaned in seen:
            raise AppError(f"Duplicate participant email '{cleaned}' in group", status_code=400, code="DUPLICATE_PARTICIPANT")
        seen.add(cleaned)
        unique_emails.append(cleaned)

    if len(unique_emails) + 1 > total_seats:
        raise AppError(
            "Total invited participants plus creator cannot exceed total_seats",
            status_code=400,
            code="GROUP_CAPACITY_MISMATCH",
        )

    # Atomically reserve full group allocation first (prevents partial allocations)
    hold_payload = dict(data.get("hold_params") or {})
    hold_payload["quantity"] = total_seats
    hold = create_resource_hold(creator, resource_id, hold_payload)

    group = GroupReservation(
        creator_user_id=creator.id,
        resource_id=resource_id,
        hold_id=uuid.UUID(hold["id"]),
        group_name=group_name,
        total_seats=total_seats,
        status="forming",
    )
    db.session.add(group)
    db.session.flush()

    db.session.add(
        GroupParticipant(
            group_id=group.id,
            email=creator.email.lower(),
            user_id=creator.id,
            status="confirmed",
            responded_at=utcnow(),
        )
    )
    for email in unique_emails:
        existing_user = User.query.filter_by(email=email).first()
        db.session.add(
            GroupParticipant(
                group_id=group.id,
                email=email,
                user_id=existing_user.id if existing_user else None,
                status="invited",
            )
        )
        if existing_user:
            create_notification(
                existing_user.id,
                "group_invite",
                f"Group invitation: {group_name}",
                f"{creator.full_name} invited you to join group reservation '{group_name}' ({total_seats} seats).",
                entity_type="group_reservation",
                entity_id=str(group.id),
            )

    record_audit_log(creator.id, "group.created", "group_reservation", group.id, {"total_seats": total_seats})
    db.session.commit()
    return {"group": group.to_dict(), "hold": hold}


def list_user_groups(user: User) -> list[dict]:
    participant_group_ids = (
        db.session.execute(
            select(GroupParticipant.group_id).where(
                or_(GroupParticipant.user_id == user.id, GroupParticipant.email == user.email.lower())
            )
        )
        .scalars()
        .all()
    )
    groups = (
        db.session.execute(
            select(GroupReservation)
            .where(
                or_(
                    GroupReservation.creator_user_id == user.id,
                    GroupReservation.id.in_(participant_group_ids) if participant_group_ids else False,
                )
            )
            .order_by(GroupReservation.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [g.to_dict() for g in groups]


def respond_group_invite(user: User, group_id: uuid.UUID, decision: str) -> dict:
    cleaned = str(decision or "").strip().lower()
    if cleaned not in {"confirmed", "declined"}:
        raise AppError("Decision must be 'confirmed' or 'declined'", status_code=400, code="VALIDATION_ERROR")

    group = db.session.get(GroupReservation, group_id)
    if group is None:
        raise AppError("Group reservation not found", status_code=404, code="GROUP_NOT_FOUND")
    if group.status == "cancelled":
        raise AppError("Group reservation was cancelled", status_code=409, code="GROUP_CANCELLED")

    participant = (
        db.session.execute(
            select(GroupParticipant).where(
                GroupParticipant.group_id == group_id,
                or_(GroupParticipant.user_id == user.id, GroupParticipant.email == user.email.lower()),
            )
        )
        .scalar_one_or_none()
    )
    if participant is None:
        raise AppError("You are not a participant in this group", status_code=403, code="FORBIDDEN")

    participant.user_id = user.id
    participant.status = cleaned
    participant.responded_at = utcnow()
    db.session.commit()
    return group.to_dict()


def confirm_group_reservation(user: User, group_id: uuid.UUID, idempotency_key: str) -> dict:
    group = db.session.get(GroupReservation, group_id)
    if group is None:
        raise AppError("Group reservation not found", status_code=404, code="GROUP_NOT_FOUND")
    if group.creator_user_id != user.id:
        raise AppError("Only the group creator can confirm the group reservation", status_code=403, code="FORBIDDEN")
    if not group.hold_id:
        raise AppError("Group hold missing", status_code=409, code="HOLD_NOT_FOUND")

    res_dict, is_replay = confirm_resource_hold(user, group.hold_id, idempotency_key)
    group.reservation_id = uuid.UUID(res_dict["id"])
    group.status = "confirmed"
    db.session.commit()
    return {"group": group.to_dict(), "reservation": res_dict, "idempotent_replay": is_replay}


def cancel_group_reservation(user: User, group_id: uuid.UUID) -> dict:
    group = db.session.get(GroupReservation, group_id)
    if group is None:
        raise AppError("Group reservation not found", status_code=404, code="GROUP_NOT_FOUND")
    if group.creator_user_id != user.id:
        raise AppError("Only the group creator can cancel the group reservation", status_code=403, code="FORBIDDEN")

    if group.hold_id:
        hold = db.session.get(ResourceHold, group.hold_id)
        if hold and hold.status == "active":
            cancel_resource_hold(user, group.hold_id)
    group.status = "cancelled"
    db.session.commit()
    return group.to_dict()
