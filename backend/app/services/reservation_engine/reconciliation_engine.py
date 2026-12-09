import uuid
from datetime import timedelta
from sqlalchemy import and_, or_, select
from app.extensions import db
from app.models.domain import Resource, ResourceAvailability, ResourceUnit
from app.models.domain_details import ComputeResourceDetail
from app.models.reservation import ResourceAllocation
from app.services.reservation_engine.expiration_engine import expire_stale_resource_holds
from app.utils.errors import AppError
from app.utils.time import to_iso_utc, utcnow
from app.utils.validators import parse_iso_datetime, parse_positive_int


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


def _parse_optional_window(params: dict | None) -> tuple:
    if not params:
        return None, None

    raw_start = params.get("slot_start") or params.get("arrival_time") or params.get("entry_time")
    raw_date = params.get("date")
    if raw_date and raw_start and "T" not in str(raw_start):
        raw_start = f"{str(raw_date).strip()}T{str(raw_start).strip()}"

    if not raw_start:
        return None, None

    window_start = parse_iso_datetime(raw_start, "slot_start")
    raw_end = params.get("slot_end") or params.get("exit_time")
    if raw_end:
        window_end = parse_iso_datetime(raw_end, "slot_end")
    else:
        raw_dur = params.get("duration_minutes") or params.get("charging_duration_minutes") or 60
        try:
            dur_int = int(raw_dur) if not isinstance(raw_dur, bool) else -1
        except (TypeError, ValueError):
            raise AppError("duration_minutes must be a positive integer", status_code=400, code="INVALID_QUANTITY")
        duration_minutes = parse_positive_int(dur_int, "duration_minutes")
        window_end = window_start + timedelta(minutes=duration_minutes)

    if window_end <= window_start:
        raise AppError("End time must be after start time", status_code=400, code="INVALID_TIME_WINDOW")
    return window_start, window_end


def compute_live_unit_summaries(resources, now=None) -> dict:
    """
    Compute per-resource live unit counts from actual PostgreSQL ResourceAllocation
    records (`active_hold` or `confirmed` whose reservation slot has not yet ended).

    Never releases a unit before its reservation `slot_end` (`slot_end > now`), and
    automatically reflects completed (`slot_end <= now`), cancelled, or expired slots.
    """
    current_time = now or utcnow()
    unit_resources = [r for r in resources if getattr(r, "units", None)]
    if not unit_resources:
        return {}

    all_unit_ids = [u.id for r in unit_resources for u in r.units]
    reserved_by_resource: dict = {}
    if all_unit_ids:
        active_allocs = (
            db.session.execute(
                select(ResourceAllocation.resource_id, ResourceAllocation.unit_id).where(
                    ResourceAllocation.unit_id.in_(all_unit_ids),
                    ResourceAllocation.status.in_(["active_hold", "confirmed"]),
                    or_(
                        ResourceAllocation.slot_end.is_(None),
                        ResourceAllocation.slot_end > current_time,
                    ),
                )
            )
            .all()
        )
        for res_id, unit_id in active_allocs:
            if unit_id is not None:
                reserved_by_resource.setdefault(res_id, set()).add(unit_id)

    summaries = {}
    checked_at = to_iso_utc(current_time)
    for r in unit_resources:
        total_units = len(r.units)
        reserved_unit_ids = reserved_by_resource.get(r.id, set())
        if r.status != "active":
            available_units = 0
            reserved_units = sum(1 for u in r.units if u.id in reserved_unit_ids)
            maintenance_units = sum(
                1 for u in r.units if u.status != "available" and u.id not in reserved_unit_ids
            )
        else:
            maintenance_units = sum(1 for u in r.units if u.status != "available")
            reserved_units = sum(
                1 for u in r.units if u.status == "available" and u.id in reserved_unit_ids
            )
            available_units = max(0, total_units - reserved_units - maintenance_units)

        summaries[r.id] = {
            "total_units": total_units,
            "available_units": available_units,
            "reserved_units": reserved_units,
            "maintenance_units": maintenance_units,
            "checked_at": checked_at,
        }
    return summaries


def get_resource_time_window_availability(
    resource_id: uuid.UUID,
    params: dict | None = None,
    expire_first: bool = True,
) -> dict:
    """
    Return G5-reconciled resource inventory plus live per-unit availability
    status ('available' | 'reserved' | 'maintenance') checked against active holds
    and confirmed reservations overlapping the requested [slot_start, slot_end).
    """
    snapshot = reconcile_resource(resource_id, expire_first=expire_first)
    resource = db.session.get(Resource, resource_id)
    window_start, window_end = _parse_optional_window(params)

    units = (
        db.session.execute(
            select(ResourceUnit)
            .where(ResourceUnit.resource_id == resource_id)
            .order_by(ResourceUnit.unit_code.asc())
        )
        .scalars()
        .all()
    )

    conflicts_by_unit: dict = {}
    if units and window_start is not None and window_end is not None:
        unit_ids = [u.id for u in units]
        overlapping = (
            db.session.execute(
                select(ResourceAllocation).where(
                    ResourceAllocation.unit_id.in_(unit_ids),
                    ResourceAllocation.status.in_(["active_hold", "confirmed"]),
                    and_(
                        ResourceAllocation.slot_start < window_end,
                        ResourceAllocation.slot_end > window_start,
                    ),
                )
            )
            .scalars()
            .all()
        )
        for alloc in overlapping:
            conflicts_by_unit.setdefault(alloc.unit_id, []).append(
                {
                    "slot_start": to_iso_utc(alloc.slot_start),
                    "slot_end": to_iso_utc(alloc.slot_end),
                    "status": alloc.status,
                }
            )

    enriched_units = []
    available_count = 0
    reserved_count = 0

    for u in units:
        u_dict = u.to_dict()
        unit_conflicts = conflicts_by_unit.get(u.id, [])
        if resource.status != "active":
            avail_status = resource.status
            is_avail = False
        elif u.status != "available":
            avail_status = u.status
            is_avail = False
        elif unit_conflicts:
            avail_status = "reserved"
            is_avail = False
            reserved_count += 1
        else:
            avail_status = "available"
            is_avail = True
            available_count += 1

        u_dict["availability_status"] = avail_status
        u_dict["is_available"] = is_avail
        u_dict["conflicts"] = unit_conflicts
        enriched_units.append(u_dict)

    if isinstance(snapshot.get("details"), dict) and units:
        snapshot["details"]["available_units"] = available_count
        snapshot["details"]["reserved_units"] = reserved_count

    snapshot["checked_at"] = to_iso_utc(utcnow())
    snapshot["slot_start"] = to_iso_utc(window_start)
    snapshot["slot_end"] = to_iso_utc(window_end)
    snapshot["available_units_count"] = available_count
    snapshot["reserved_units_count"] = reserved_count
    snapshot["units"] = enriched_units
    return snapshot
