import uuid
from sqlalchemy import select
from app.extensions import db
from app.models.domain import Resource, ResourceAvailability, ResourceUnit
from app.models.domain_details import ComputeResourceDetail
from app.models.reservation import ResourceAllocation
from app.services.reservation_engine.expiration_engine import expire_stale_resource_holds
from app.utils.errors import AppError


def reconcile_resource(resource_id: uuid.UUID, expire_first: bool = True) -> dict:
    """
    Verify G5 inventory reconciliation across quantity, compute, unique time-slot,
    and hybrid dock allocation strategies.
    """
    if expire_first:
        expire_stale_resource_holds(resource_id)

    resource = db.session.get(Resource, resource_id)
    if resource is None:
        raise AppError("Resource not found", status_code=404, code="RESOURCE_NOT_FOUND")

    allocations = (
        db.session.execute(
            select(ResourceAllocation).where(
                ResourceAllocation.resource_id == resource_id,
                ResourceAllocation.status.in_(["active_hold", "confirmed"]),
            )
        )
        .scalars()
        .all()
    )
    active_holds = [a for a in allocations if a.status == "active_hold"]
    confirmed_allocs = [a for a in allocations if a.status == "confirmed"]

    strategy = resource.allocation_strategy
    reconciled = True
    details = {}

    if strategy == "quantity":
        avail = db.session.get(ResourceAvailability, resource_id)
        if avail is None:
            reconciled = False
            details = {"error": "Missing ResourceAvailability"}
        else:
            held_qty = sum(a.quantity for a in active_holds)
            confirmed_qty = sum(a.quantity for a in confirmed_allocs)
            expected_rem = avail.total_capacity - held_qty - confirmed_qty
            reconciled = avail.remaining_capacity == expected_rem
            details = {
                "total_capacity": avail.total_capacity,
                "remaining_capacity": avail.remaining_capacity,
                "expected_remaining_capacity": expected_rem,
                "active_hold_units": held_qty,
                "confirmed_units": confirmed_qty,
            }

    elif strategy == "compute":
        comp = db.session.get(ComputeResourceDetail, resource_id)
        if comp is None:
            reconciled = False
            details = {"error": "Missing ComputeResourceDetail"}
        else:
            used_gpus = sum(int((a.compute_spec or {}).get("gpu_count", 0)) for a in allocations)
            used_vram = sum(int((a.compute_spec or {}).get("vram_gb", 0)) for a in allocations)
            used_cpu = sum(int((a.compute_spec or {}).get("cpu_cores", 0)) for a in allocations)
            used_ram = sum(int((a.compute_spec or {}).get("ram_gb", 0)) for a in allocations)
            used_storage = sum(int((a.compute_spec or {}).get("storage_gb", 0)) for a in allocations)

            reconciled = (
                comp.remaining_gpu_count == comp.total_gpu_count - used_gpus
                and comp.remaining_vram_gb == comp.total_vram_gb - used_vram
                and comp.remaining_cpu_cores == comp.total_cpu_cores - used_cpu
                and comp.remaining_ram_gb == comp.total_ram_gb - used_ram
                and comp.remaining_storage_gb == comp.total_storage_gb - used_storage
            )
            details = {
                "gpu_count": {"total": comp.total_gpu_count, "remaining": comp.remaining_gpu_count, "allocated": used_gpus},
                "vram_gb": {"total": comp.total_vram_gb, "remaining": comp.remaining_vram_gb, "allocated": used_vram},
                "cpu_cores": {"total": comp.total_cpu_cores, "remaining": comp.remaining_cpu_cores, "allocated": used_cpu},
                "ram_gb": {"total": comp.total_ram_gb, "remaining": comp.remaining_ram_gb, "allocated": used_ram},
                "storage_gb": {"total": comp.total_storage_gb, "remaining": comp.remaining_storage_gb, "allocated": used_storage},
            }

    else:
        # unique_timeslot or hybrid_dock: verify zero overlapping active/confirmed intervals per unit
        units = (
            db.session.execute(select(ResourceUnit).where(ResourceUnit.resource_id == resource_id))
            .scalars()
            .all()
        )
        overlaps = 0
        by_unit = {}
        for alloc in allocations:
            by_unit.setdefault(alloc.unit_id, []).append(alloc)

        for unit_allocs in by_unit.values():
            ordered = sorted(unit_allocs, key=lambda item: item.slot_start)
            for idx in range(1, len(ordered)):
                if ordered[idx].slot_start < ordered[idx - 1].slot_end:
                    overlaps += 1

        reconciled = overlaps == 0
        details = {
            "total_units": len(units),
            "available_units": sum(1 for u in units if u.status == "available"),
            "active_hold_allocations": len(active_holds),
            "confirmed_allocations": len(confirmed_allocs),
            "overlapping_conflicts": overlaps,
        }

    return {
        "resource_id": str(resource.id),
        "allocation_strategy": strategy,
        "reconciled": reconciled,
        "active_holds_count": len(active_holds),
        "confirmed_allocations_count": len(confirmed_allocs),
        "details": details,
    }
