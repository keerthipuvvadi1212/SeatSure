from app.extensions import db
from app.models.reservation import AuditLog


def record_audit_log(
    actor_user_id,
    action: str,
    entity_type: str,
    entity_id,
    details: dict | None = None,
) -> AuditLog:
    """Append an audit log entry to the current database session."""
    entry = AuditLog(
        actor_user_id=actor_user_id,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        details_json=details or {},
    )
    db.session.add(entry)
    return entry
