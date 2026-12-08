import uuid
from sqlalchemy import select
from app.extensions import db
from app.models.reservation import Reservation, ResourceHold
from app.models.user import User
from app.services.reservation_engine.expiration_engine import expire_stale_resource_holds
from app.utils.errors import AppError
from app.utils.time import utcnow


def list_user_resource_holds(user: User, status_filter: str | None = None) -> list[dict]:
    now = utcnow()
    stale_resource_ids = (
        db.session.execute(
            select(ResourceHold.resource_id)
            .where(
                ResourceHold.user_id == user.id,
                ResourceHold.status == "active",
                ResourceHold.expires_at <= now,
            )
            .distinct()
            .order_by(ResourceHold.resource_id)
        )
        .scalars()
        .all()
    )
    db.session.rollback()

    for res_id in stale_resource_ids:
        expire_stale_resource_holds(res_id)

    query = select(ResourceHold).where(ResourceHold.user_id == user.id)
    if status_filter:
        query = query.where(ResourceHold.status == status_filter.strip().lower())
    query = query.order_by(ResourceHold.created_at.desc())

    holds = db.session.execute(query).scalars().all()
    return [h.to_dict() for h in holds]


def get_user_resource_hold(user: User, hold_id: uuid.UUID) -> dict:
    hold = db.session.get(ResourceHold, hold_id)
    if hold is None:
        raise AppError("Hold not found", status_code=404, code="HOLD_NOT_FOUND")
    if hold.user_id != user.id:
        raise AppError("You are not authorized to access this hold", status_code=403, code="FORBIDDEN")

    if hold.status == "active" and hold.expires_at <= utcnow():
        res_id = hold.resource_id
        db.session.rollback()
        expire_stale_resource_holds(res_id)
        hold = db.session.get(ResourceHold, hold_id)

    return hold.to_dict()


def list_user_reservations(user: User, status_filter: str | None = None) -> list[dict]:
    query = select(Reservation).where(Reservation.user_id == user.id)
    if status_filter:
        query = query.where(Reservation.status == status_filter.strip().lower())
    query = query.order_by(Reservation.created_at.desc())

    rows = db.session.execute(query).scalars().all()
    return [r.to_dict() for r in rows]


def get_user_reservation(user: User, reservation_id: uuid.UUID) -> dict:
    res = db.session.get(Reservation, reservation_id)
    if res is None:
        raise AppError("Reservation not found", status_code=404, code="RESERVATION_NOT_FOUND")
    if res.user_id != user.id:
        raise AppError("You are not authorized to access this reservation", status_code=403, code="FORBIDDEN")
    return res.to_dict()
