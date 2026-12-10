import uuid
from datetime import timedelta
from sqlalchemy import and_, func, select
from app.extensions import db
from app.models.domain import DomainCategory, Resource, ResourceAvailability, ResourceUnit
from app.models.domain_details import (
    ComputeResourceDetail,
    EvChargingDetail,
    EventDetail,
    LabEquipmentDetail,
    ParkingFacilityDetail,
    WarehouseDockDetail,
)
from app.models.event import Event
from app.models.reservation import ResourceAllocation, ResourceHold
from app.models.user import User
from app.services.audit_service import record_audit_log
from app.services.reservation_engine.expiration_engine import expire_stale_resource_holds_in_tx
from app.services.seat_map_service import auto_pick_available_seats_in_tx, validate_seat_labels_in_tx
from app.utils.errors import AppError
from app.utils.time import utcnow
from app.utils.validators import (
    normalize_parking_vehicle_type,
    parse_iso_datetime,
    parse_positive_int,
    parse_uuid,
    require_non_empty_string,
)


def _find_unit_overlap(unit_id: uuid.UUID, slot_start, slot_end) -> ResourceAllocation | None:
    return (
        db.session.execute(
            select(ResourceAllocation)
            .where(
                ResourceAllocation.unit_id == unit_id,
                ResourceAllocation.status.in_(["active_hold", "confirmed"]),
                and_(
                    ResourceAllocation.slot_start < slot_end,
                    ResourceAllocation.slot_end > slot_start,
                ),
            )
            .limit(1)
        )
        .scalar_one_or_none()
    )


def _select_and_lock_non_overlapping_unit(
    resource: Resource,
    slot_start,
    slot_end,
    unit_id: uuid.UUID | None = None,
    unit_code: str | None = None,
    require_ev: bool = False,
    require_covered: bool = False,
    require_accessible: bool = False,
    zone_preference: str | None = None,
) -> ResourceUnit:
    query = select(ResourceUnit).where(ResourceUnit.resource_id == resource.id)
    if unit_id is not None:
        query = query.where(ResourceUnit.id == unit_id)
    elif unit_code:
        query = query.where(ResourceUnit.unit_code == unit_code.strip())
    if require_ev:
        query = query.where(ResourceUnit.is_ev_compatible.is_(True))
    if require_covered:
        query = query.where(ResourceUnit.is_covered.is_(True))
    if require_accessible:
        query = query.where(ResourceUnit.is_accessible.is_(True))
    if zone_preference:
        query = query.where(ResourceUnit.zone_label.ilike(f"%{zone_preference.strip()}%"))

    candidates = (
        db.session.execute(query.order_by(ResourceUnit.unit_code.asc()).with_for_update().execution_options(populate_existing=True))
        .scalars()
        .all()
    )
    if not candidates:
        raise AppError("No matching resource unit found", status_code=404, code="UNIT_NOT_FOUND")

    active_candidates = [u for u in candidates if u.status == "available"]
    if not active_candidates:
        raise AppError("Requested resource unit is currently unavailable or in maintenance", status_code=409, code="UNIT_UNAVAILABLE")

    for candidate in active_candidates:
        if _find_unit_overlap(candidate.id, slot_start, slot_end) is None:
            return candidate

    unit_ref = active_candidates[0].unit_code if unit_id is not None or unit_code else None
    msg = (
        f"{unit_ref} is already reserved for the selected time window"
        if unit_ref
        else "Requested time slot overlaps with an existing hold or reservation"
    )
    raise AppError(
        msg,
        status_code=409,
        code="TIME_SLOT_CONFLICT",
    )


def create_resource_hold(user: User, resource_id: uuid.UUID, data: dict) -> dict:
    """
    Create a concurrency-safe temporary hold across any of SeatSure's 6 domains.
    Enforces strict lock order: Resource -> Strategy/Unit rows -> ResourceHold/Allocation.
    """
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    now = utcnow()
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
            raise AppError("Resource not found", status_code=404, code="RESOURCE_NOT_FOUND")

        domain = db.session.get(DomainCategory, resource.domain_id)
        if domain is None or not domain.is_active:
            db.session.rollback()
            raise AppError("This domain category is currently disabled", status_code=409, code="DOMAIN_DISABLED")

        if resource.status != "active":
            db.session.rollback()
            raise AppError("Resource is not currently accepting reservations", status_code=409, code="RESOURCE_INACTIVE")

        if resource.provider and resource.provider.status != "approved":
            db.session.rollback()
            raise AppError("Resource provider is not currently active", status_code=409, code="PROVIDER_INACTIVE")

        expire_stale_resource_holds_in_tx(resource, now=now)

        # Abuse protection: cap active unconfirmed holds per user per resource
        active_user_holds = db.session.execute(
            select(func.count(ResourceHold.id)).where(
                ResourceHold.user_id == user.id,
                ResourceHold.resource_id == resource.id,
                ResourceHold.status == "active",
            )
        ).scalar_one()
        if active_user_holds >= 5:
            db.session.rollback()
            raise AppError(
                "You have reached the maximum concurrent active holds (5) for this resource. Please confirm or cancel an existing hold.",
                status_code=429,
                code="HOLD_ABUSE_LIMIT",
            )

        ttl_seconds = int(domain.default_hold_ttl_seconds or 120)
        expires_at = now + timedelta(seconds=ttl_seconds)
        strategy = resource.allocation_strategy

        chosen_unit_id = None
        slot_start = None
        slot_end = None
        quantity = 1
        metadata = {}
        compute_spec = None

        if strategy == "quantity":
            quantity = parse_positive_int(data.get("quantity", 1), "quantity")
            avail = (
                db.session.execute(
                    select(ResourceAvailability)
                    .where(ResourceAvailability.resource_id == resource.id)
                    .with_for_update()
                    .execution_options(populate_existing=True)
                )
                .scalar_one_or_none()
            )
            if avail is None:
                raise AppError("Resource availability configuration missing", status_code=500, code="INVENTORY_MISSING")

            ev_detail = db.session.get(EventDetail, resource.id)
            if ev_detail and ev_detail.event_date <= now:
                raise AppError("Cannot reserve seats for a past event", status_code=409, code="EVENT_ENDED")

            if avail.remaining_capacity < quantity:
                raise AppError(
                    f"Insufficient availability (requested {quantity}, remaining {avail.remaining_capacity})",
                    status_code=409,
                    code="INSUFFICIENT_CAPACITY",
                )

            seat_labels = None
            raw_labels = data.get("seat_labels")
            if resource.legacy_event_id:
                if raw_labels is not None and not (isinstance(raw_labels, list) and len(raw_labels) == 0):
                    seat_labels = validate_seat_labels_in_tx(
                        resource.legacy_event_id,
                        avail.total_capacity,
                        raw_labels,
                        quantity,
                    )
                else:
                    seat_labels = auto_pick_available_seats_in_tx(
                        resource.legacy_event_id,
                        avail.total_capacity,
                        quantity,
                        now=now,
                    )

            avail.remaining_capacity -= quantity
            avail.updated_at = now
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
                    if ev.remaining_seats < quantity:
                        raise AppError("Insufficient event seats remaining", status_code=409, code="INSUFFICIENT_SEATS")
                    ev.remaining_seats -= quantity

            metadata = {
                "ticket_category": data.get("ticket_category") or (ev_detail.ticket_category if ev_detail else "General"),
                "seat_labels": seat_labels or [],
            }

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
            if comp is None:
                raise AppError("Compute specification missing", status_code=500, code="INVENTORY_MISSING")

            gpu_count = parse_positive_int(data.get("gpu_count", 1), "gpu_count")
            vram_gb = parse_positive_int(data.get("vram_gb", gpu_count * comp.vram_per_gpu_gb), "vram_gb")
            cpu_cores = parse_positive_int(data.get("cpu_cores", 4), "cpu_cores")
            ram_gb = parse_positive_int(data.get("ram_gb", 16), "ram_gb")
            storage_gb = parse_positive_int(data.get("storage_gb", 50), "storage_gb")
            compute_duration_hours = parse_positive_int(data.get("compute_duration_hours", 1), "compute_duration_hours")
            if compute_duration_hours > comp.max_compute_duration_hours:
                raise AppError(
                    f"Compute duration cannot exceed {comp.max_compute_duration_hours} hours",
                    status_code=400,
                    code="DURATION_EXCEEDED",
                )
            job_priority = str(data.get("job_priority", "normal")).strip().lower()
            allowed_prios = {p.strip().lower() for p in comp.allowed_priorities.split(",") if p.strip()}
            if job_priority not in allowed_prios:
                raise AppError(
                    f"Job priority must be one of: {', '.join(sorted(allowed_prios))}",
                    status_code=400,
                    code="INVALID_PRIORITY",
                )

            if (
                comp.remaining_gpu_count < gpu_count
                or comp.remaining_vram_gb < vram_gb
                or comp.remaining_cpu_cores < cpu_cores
                or comp.remaining_ram_gb < ram_gb
                or comp.remaining_storage_gb < storage_gb
            ):
                raise AppError(
                    "Insufficient compute capacity for requested GPU/VRAM/CPU/RAM/Storage allocation",
                    status_code=409,
                    code="INSUFFICIENT_COMPUTE",
                )

            comp.remaining_gpu_count -= gpu_count
            comp.remaining_vram_gb -= vram_gb
            comp.remaining_cpu_cores -= cpu_cores
            comp.remaining_ram_gb -= ram_gb
            comp.remaining_storage_gb -= storage_gb

            quantity = gpu_count
            compute_spec = {
                "gpu_count": gpu_count,
                "vram_gb": vram_gb,
                "cpu_cores": cpu_cores,
                "ram_gb": ram_gb,
                "storage_gb": storage_gb,
            }
            metadata = {
                **compute_spec,
                "gpu_model": comp.gpu_model,
                "compute_duration_hours": compute_duration_hours,
                "job_priority": job_priority,
            }

        elif strategy == "unique_timeslot":
            raw_start = data.get("slot_start") or data.get("entry_time")
            raw_end = data.get("slot_end") or data.get("exit_time")
            slot_start = parse_iso_datetime(raw_start, "slot_start")

            if raw_end:
                slot_end = parse_iso_datetime(raw_end, "slot_end")
            else:
                duration_minutes = parse_positive_int(
                    data.get("duration_minutes") or data.get("charging_duration_minutes") or data.get("usage_duration_minutes", 60),
                    "duration_minutes",
                )
                slot_end = slot_start + timedelta(minutes=duration_minutes)

            if slot_end <= slot_start:
                raise AppError("End time must be after start time", status_code=400, code="INVALID_TIME_WINDOW")
            if slot_end <= now:
                raise AppError("Reservation window must end in the future", status_code=400, code="PAST_TIME_WINDOW")

            duration_mins = int((slot_end - slot_start).total_seconds() // 60)
            if domain.slug == "lab_equipment":
                lab_detail = db.session.get(LabEquipmentDetail, resource.id)
                if lab_detail and duration_mins > lab_detail.max_usage_minutes:
                    raise AppError(
                        f"Lab usage duration cannot exceed {lab_detail.max_usage_minutes} minutes",
                        status_code=400,
                        code="DURATION_EXCEEDED",
                    )

            requested_unit_id = parse_uuid(data["unit_id"], "unit_id") if data.get("unit_id") else None
            requested_unit_code = data.get("unit_code")
            require_ev = bool(data.get("require_ev", False))
            parking_vehicle_type = None
            facility_vehicle_type = None
            if domain.slug == "smart_parking":
                parking_detail = db.session.get(ParkingFacilityDetail, resource.id)
                facility_vehicle_type = normalize_parking_vehicle_type(
                    parking_detail.vehicle_type if parking_detail else "car",
                    allow_any=True,
                )
                raw_vehicle = data.get("vehicle_type")
                if raw_vehicle is None or (isinstance(raw_vehicle, str) and not raw_vehicle.strip()):
                    parking_vehicle_type = "car" if facility_vehicle_type == "any" else facility_vehicle_type
                else:
                    parking_vehicle_type = normalize_parking_vehicle_type(raw_vehicle, allow_any=False)
                    if facility_vehicle_type != "any" and parking_vehicle_type != facility_vehicle_type:
                        db.session.rollback()
                        raise AppError(
                            f"This parking facility only permits '{facility_vehicle_type.upper()}' parking. '{parking_vehicle_type.upper()}' bookings are not allowed.",
                            status_code=400,
                            code="VEHICLE_TYPE_MISMATCH",
                        )
                if require_ev and parking_detail and not parking_detail.is_ev_compatible:
                    db.session.rollback()
                    raise AppError("This parking facility does not support EV charging slots", status_code=409, code="EV_NOT_SUPPORTED")

            unit = _select_and_lock_non_overlapping_unit(
                resource,
                slot_start,
                slot_end,
                unit_id=requested_unit_id,
                unit_code=requested_unit_code,
                require_ev=require_ev,
                require_covered=bool(data.get("require_covered", False)),
                require_accessible=bool(data.get("require_accessible", False)),
                zone_preference=data.get("zone_preference"),
            )
            chosen_unit_id = unit.id

            metadata = {
                "unit_code": unit.unit_code,
                "unit_label": unit.label,
                "duration_minutes": duration_mins,
            }
            if domain.slug == "ev_charging":
                ev_c = db.session.get(EvChargingDetail, resource.id)
                metadata["connector_type"] = ev_c.connector_type if ev_c else None
                metadata["power_capacity_kw"] = unit.power_kw or (ev_c.power_capacity_kw if ev_c else None)
            elif domain.slug == "lab_equipment":
                lab_d = db.session.get(LabEquipmentDetail, resource.id)
                metadata["supervisor_name"] = lab_d.supervisor_name if lab_d else None
                metadata["laboratory_name"] = lab_d.laboratory_name if lab_d else None
            elif domain.slug == "smart_parking":
                metadata["vehicle_type"] = parking_vehicle_type
                metadata["facility_vehicle_type"] = facility_vehicle_type
                metadata["ev_slot"] = unit.is_ev_compatible

        elif strategy == "hybrid_dock":
            wh_detail = db.session.get(WarehouseDockDetail, resource.id)
            if wh_detail is None:
                raise AppError("Warehouse dock details missing", status_code=500, code="INVENTORY_MISSING")

            arrival_raw = data.get("arrival_time") or data.get("slot_start")
            slot_start = parse_iso_datetime(arrival_raw, "arrival_time")
            loading_mins = parse_positive_int(
                data.get("loading_duration_minutes", wh_detail.default_loading_minutes),
                "loading_duration_minutes",
            )
            unloading_mins = parse_positive_int(
                data.get("unloading_duration_minutes", wh_detail.default_unloading_minutes),
                "unloading_duration_minutes",
            )
            slot_end = slot_start + timedelta(minutes=loading_mins + unloading_mins)
            if slot_end <= now:
                raise AppError("Dock arrival window must end in the future", status_code=400, code="PAST_TIME_WINDOW")

            truck_id = require_non_empty_string(data.get("truck_id"), "truck_id", max_length=64)
            cargo_type = require_non_empty_string(data.get("cargo_type"), "cargo_type", max_length=80)
            quantity = parse_positive_int(data.get("quantity", 1), "quantity")
            if quantity > wh_detail.dock_capacity:
                raise AppError(
                    f"Requested load quantity ({quantity}) exceeds dock capacity ({wh_detail.dock_capacity})",
                    status_code=409,
                    code="DOCK_CAPACITY_EXCEEDED",
                )

            requested_unit_id = parse_uuid(data["unit_id"], "unit_id") if data.get("unit_id") else None
            requested_unit_code = data.get("unit_code") or data.get("dock_id")
            unit = _select_and_lock_non_overlapping_unit(
                resource,
                slot_start,
                slot_end,
                unit_id=requested_unit_id,
                unit_code=requested_unit_code,
            )
            chosen_unit_id = unit.id
            metadata = {
                "dock_code": unit.unit_code,
                "truck_id": truck_id,
                "cargo_type": cargo_type,
                "loading_duration_minutes": loading_mins,
                "unloading_duration_minutes": unloading_mins,
                "dock_capacity": wh_detail.dock_capacity,
            }

        else:
            raise AppError("Unsupported allocation strategy", status_code=500, code="UNSUPPORTED_STRATEGY")

        hold = ResourceHold(
            user_id=user.id,
            resource_id=resource.id,
            unit_id=chosen_unit_id,
            quantity=quantity,
            slot_start=slot_start,
            slot_end=slot_end,
            metadata_json=metadata,
            status="active",
            expires_at=expires_at,
        )
        db.session.add(hold)
        db.session.flush()

        allocation = ResourceAllocation(
            resource_id=resource.id,
            unit_id=chosen_unit_id,
            hold_id=hold.id,
            allocation_type=strategy,
            quantity=quantity,
            slot_start=slot_start,
            slot_end=slot_end,
            compute_spec=compute_spec,
            status="active_hold",
        )
        db.session.add(allocation)
        record_audit_log(
            user.id,
            "hold.created",
            "resource_hold",
            hold.id,
            {"resource_id": str(resource.id), "domain": domain.slug, "quantity": quantity},
        )
        db.session.commit()
        return hold.to_dict()
    except AppError:
        db.session.rollback()
        raise
    except Exception:
        db.session.rollback()
        raise
