import uuid
from sqlalchemy import func, select, update
from app.extensions import db
from app.models.innovations import Notification
from app.models.user import User
from app.utils.errors import AppError


def create_notification(
    user_id: uuid.UUID,
    event_type: str,
    title: str,
    message: str,
    entity_type: str | None = None,
    entity_id: str | None = None,
) -> Notification:
    note = Notification(
        user_id=user_id,
        event_type=event_type,
        title=title[:160],
        message=message,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id else None,
        is_read=False,
    )
    db.session.add(note)
    return note


def list_user_notifications(user: User, unread_only: bool = False, limit: int = 40) -> dict:
    query = select(Notification).where(Notification.user_id == user.id)
    if unread_only:
        query = query.where(Notification.is_read.is_(False))
    query = query.order_by(Notification.created_at.desc()).limit(min(max(1, limit), 100))

    items = db.session.execute(query).scalars().all()
    unread_count = db.session.execute(
        select(func.count(Notification.id)).where(
            Notification.user_id == user.id,
            Notification.is_read.is_(False),
        )
    ).scalar_one()

    return {
        "notifications": [n.to_dict() for n in items],
        "unread_count": int(unread_count),
    }


def mark_notification_read(user: User, notification_id: uuid.UUID) -> dict:
    note = db.session.get(Notification, notification_id)
    if note is None:
        raise AppError("Notification not found", status_code=404, code="NOTIFICATION_NOT_FOUND")
    if note.user_id != user.id:
        raise AppError("You cannot modify another user's notification", status_code=403, code="FORBIDDEN")
    note.is_read = True
    db.session.commit()
    return note.to_dict()


def mark_all_notifications_read(user: User) -> int:
    res = db.session.execute(
        update(Notification)
        .where(Notification.user_id == user.id, Notification.is_read.is_(False))
        .values(is_read=True)
    )
    db.session.commit()
    return int(res.rowcount or 0)
