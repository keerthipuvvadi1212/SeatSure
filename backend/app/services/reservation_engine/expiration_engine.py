import uuid
from datetime import datetime
from sqlalchemy import select
from app.extensions import db
from app.models.domain import Resource, ResourceAvailability
from app.models.domain_details import ComputeResourceDetail
from app.models.event import Event
from app.models.reservation import ResourceAllocation, ResourceHold
from app.services.audit_service import record_audit_log
from app.services.expiration_service import sweep_expired_holds as sweep_legacy_event_holds
from app.services.notification_service import create_notification
from app.utils.time import utcnow


def release_allocation_inventory_in_tx(resource: Resource, allocation: ResourceAllocation) -> None:
    """
    Restore inventory for a single ResourceAllocation inside a row-locked transaction.
    Caller must lock `resource` (and child availability/compute/legacy event rows).
    """
    if allocation.status == "released":
        return

    strategy = resource.allocation_strategy
    if strategy == "quantity":
        avail = (
            db.session.execute(
                select(ResourceAvailability)
                .where(ResourceAvailability.resource_id == resource.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one_or_none()
        )
        if avail is not None:
            avail.remaining_capacity += allocation.quantity
            avail.updated_at = utcnow()
        if resource.legacy_event_id:
            ev = (
                db.session.execute(
                    select(Event)
                    .where(Event.id == resource.legacy_event_id)
                    .with_for_update()
                    .execution_options(populate_existing=True)
                )
                .scalar_one_or_none()
            )
            if ev is not None:
                ev.remaining_seats += allocation.quantity

    elif strategy == "compute":
        comp = (
            db.session.execute(
                select(ComputeResourceDetail)
                .where(ComputeResourceDetail.resource_id == resource.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one_or_none()
        )
        spec = allocation.compute_spec or {}
        if comp is not None:
            comp.remaining_gpu_count += int(spec.get("gpu_count", 0))
            comp.remaining_vram_gb += int(spec.get("vram_gb", 0))
            comp.remaining_cpu_cores += int(spec.get("cpu_cores", 0))
            comp.remaining_ram_gb += int(spec.get("ram_gb", 0))
            comp.remaining_storage_gb += int(spec.get("storage_gb", 0))

    allocation.status = "released"


def expire_stale_resource_holds_in_tx(resource: Resource, now: datetime | None = None) -> int:
    """
    Expire stale active holds for a locked Resource inside the active transaction.
    Restores inventory once per expired hold.
    """
    current_time = now or utcnow()
    stale_holds = (
        db.session.execute(
            select(ResourceHold)
            .where(
                ResourceHold.resource_id == resource.id,
                ResourceHold.status == "active",
                ResourceHold.expires_at <= current_time,
            )
            .order_by(ResourceHold.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        .scalars()
        .all()
    )

    expired_count = 0
    for hold in stale_holds:
        hold.status = "expired"
        alloc = (
            db.session.execute(
                select(ResourceAllocation)
                .where(ResourceAllocation.hold_id == hold.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one_or_none()
        )
        if alloc is not None and alloc.status != "released":
            release_allocation_inventory_in_tx(resource, alloc)
        create_notification(
            hold.user_id,
            "hold_expired",
            f"Hold expired: {resource.title}",
            f"Your temporary hold on {resource.title} expired after TTL and inventory was released.",
            entity_type="resource_hold",
            entity_id=str(hold.id),
        )
        record_audit_log(
            None,
            "hold.expired",
            "resource_hold",
            hold.id,
            {"resource_id": str(resource.id), "quantity": hold.quantity},
        )
        expired_count += 1

    return expired_count


def expire_stale_resource_holds(resource_id: uuid.UUID) -> int:
    try:
        resource = (
            db.session.execute(
                select(Resource)
                .where(Resource.id == resource_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalar_one_or_none()
        )
        if resource is None:
            db.session.rollback()
            return 0
        count = expire_stale_resource_holds_in_tx(resource)
        db.session.commit()
        return count
    except Exception:
        db.session.rollback()
        raise


def sweep_all_expired_holds() -> dict:
    """Sweep expired holds across both legacy events and multi-domain resources."""
    legacy_freed = sweep_legacy_event_holds()

    now = utcnow()
    resource_ids = (
        db.session.execute(
            select(ResourceHold.resource_id)
            .where(ResourceHold.status == "active", ResourceHold.expires_at <= now)
            .distinct()
            .order_by(ResourceHold.resource_id)
        )
        .scalars()
        .all()
    )
    db.session.rollback()

    resource_expired = 0
    for res_id in resource_ids:
        resource_expired += expire_stale_resource_holds(res_id)

    return {"legacy_seats_freed": legacy_freed, "resource_holds_expired": resource_expired}
