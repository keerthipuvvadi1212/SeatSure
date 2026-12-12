import uuid
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from app.extensions import db
from app.middleware.auth import require_approved_provider
from app.models.booking import Booking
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
from app.models.hold import Hold
from app.models.innovations import GroupParticipant, GroupReservation, WaitlistEntry
from app.models.reservation import Reservation, ResourceAllocation, ResourceHold
from app.models.user import User
from app.services.audit_service import record_audit_log
from app.services.domain_service import get_domain_by_slug
from app.services.expiration_service import expire_stale_holds_for_event_in_tx
from app.services.reservation_engine.expiration_engine import (
    expire_stale_resource_holds_in_tx,
    sweep_all_expired_holds,
)
from app.services.reservation_engine.reconciliation_engine import (
    compute_live_unit_summaries,
    get_resource_time_window_availability,
    reconcile_resource,
)
from app.utils.errors import AppError
from app.utils.time import get_effective_resource_status, now_kolkata, utcnow
from app.utils.validators import (
    normalize_parking_vehicle_type,
    parse_iso_datetime,
    parse_positive_int,
    require_non_empty_string,
)

ALLOWED_EVENT_TYPES = {"conference", "workshop", "college_fest", "hackathon", "seminar", "concert", "other"}


def _build_units_from_payload(
    resource_id: uuid.UUID,
    unit_type: str,
    raw_units,
    default_prefix: str,
    default_count: int = 1,
    is_ev_compatible: bool = False,
    power_kw: float | None = None,
) -> list[ResourceUnit]:
    units = []
    if isinstance(raw_units, list) and raw_units:
        seen_codes = set()
        for idx, item in enumerate(raw_units, start=1):
            if isinstance(item, dict):
                code = require_non_empty_string(item.get("unit_code") or f"{default_prefix}-{idx}", "unit_code", max_length=64)
                label = require_non_empty_string(item.get("label") or code, "label", max_length=120)
                ev_flag = bool(item.get("is_ev_compatible", is_ev_compatible))
                p_kw = float(item["power_kw"]) if item.get("power_kw") is not None else power_kw
                z_lbl = item.get("zone_label")
                cov = bool(item.get("is_covered", False))
                acc = bool(item.get("is_accessible", False))
            else:
                code = require_non_empty_string(str(item), "unit_code", max_length=64)
                label = code
                ev_flag = is_ev_compatible
                p_kw = power_kw
                z_lbl = None
                cov = False
                acc = False
            if code in seen_codes:
                raise AppError(f"Duplicate unit code '{code}'", status_code=400, code="DUPLICATE_UNIT_CODE")
            seen_codes.add(code)
            units.append(
                ResourceUnit(
                    resource_id=resource_id,
                    unit_code=code,
                    label=label,
                    unit_type=unit_type,
                    is_ev_compatible=ev_flag,
                    power_kw=p_kw,
                    zone_label=z_lbl,
                    is_covered=cov,
                    is_accessible=acc,
                    status="available",
                )
            )
    else:
        count = parse_positive_int(default_count, "unit_count")
        if count > 200:
            raise AppError("Cannot create more than 200 individual units at once", status_code=400, code="VALIDATION_ERROR")
        zone_cycle = ["Near Entrance", "Center", "Near Exit"]
        for idx in range(1, count + 1):
            code = f"{default_prefix}-{idx:02d}"
            units.append(
                ResourceUnit(
                    resource_id=resource_id,
                    unit_code=code,
                    label=code,
                    unit_type=unit_type,
                    is_ev_compatible=is_ev_compatible,
                    power_kw=power_kw,
                    zone_label=zone_cycle[(idx - 1) % 3] if unit_type == "parking_slot" else None,
                    is_covered=(idx % 2 == 1) if unit_type == "parking_slot" else False,
                    is_accessible=(idx <= 2) if unit_type == "parking_slot" else False,
                    status="available",
                )
            )
    return units


def create_resource(provider_user: User, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")

    provider = require_approved_provider(provider_user)
    domain_slug = require_non_empty_string(data.get("domain_slug"), "domain_slug", max_length=64).lower()
    domain = get_domain_by_slug(domain_slug)
    if not domain.is_active:
        raise AppError(f"Domain '{domain.name}' is currently disabled", status_code=409, code="DOMAIN_DISABLED")

    title = require_non_empty_string(data.get("title") or data.get("name"), "Resource title", max_length=200)
    description = require_non_empty_string(data.get("description"), "Description", max_length=5000)
    location = require_non_empty_string(data.get("location"), "Location", max_length=255)
    details = data.get("details") if isinstance(data.get("details"), dict) else data

    requires_approval = bool(data.get("requires_approval", False))
    try:
        price_per_unit = float(data.get("price_per_unit", 0.0) or 0.0)
    except (TypeError, ValueError):
        raise AppError("price_per_unit must be a number", status_code=400, code="VALIDATION_ERROR")
    if price_per_unit < 0:
        raise AppError("price_per_unit cannot be negative", status_code=400, code="VALIDATION_ERROR")

    resource = Resource(
        provider_id=provider.id,
        domain_id=domain.id,
        title=title,
        description=description,
        location=location,
        allocation_strategy=domain.allocation_strategy,
        requires_approval=requires_approval,
        price_per_unit=price_per_unit,
        status="active",
    )
    db.session.add(resource)
    db.session.flush()

    if domain.slug == "event_booking":
        event_type = str(details.get("event_type", "conference")).strip().lower()
        if event_type not in ALLOWED_EVENT_TYPES:
            raise AppError("Invalid event_type", status_code=400, code="VALIDATION_ERROR")
        ticket_category = require_non_empty_string(
            details.get("ticket_category", "General"), "ticket_category", max_length=60
        )
        event_date = parse_iso_datetime(details.get("event_date"), "event_date")
        if event_date <= utcnow():
            raise AppError("Event date must be in the future", status_code=400, code="INVALID_EVENT_DATE")
        capacity = parse_positive_int(details.get("capacity"), "capacity")

        legacy_event = Event(
            organizer_id=provider_user.id,
            name=title,
            description=description,
            location=location,
            event_date=event_date,
            capacity=capacity,
            remaining_seats=capacity,
        )
        db.session.add(legacy_event)
        db.session.flush()
        resource.legacy_event_id = legacy_event.id

        db.session.add(
            EventDetail(
                resource_id=resource.id,
                event_type=event_type,
                ticket_category=ticket_category,
                event_date=event_date,
            )
        )
        db.session.add(
            ResourceAvailability(
                resource_id=resource.id,
                total_capacity=capacity,
                remaining_capacity=capacity,
            )
        )

    elif domain.slug == "ai_gpu_compute":
        gpu_model = require_non_empty_string(details.get("gpu_model"), "gpu_model", max_length=100)
        gpu_count = parse_positive_int(details.get("gpu_count"), "gpu_count")
        vram_per_gpu = parse_positive_int(details.get("vram_per_gpu_gb"), "vram_per_gpu_gb")
        total_vram = int(details.get("total_vram_gb") or (gpu_count * vram_per_gpu))
        if total_vram <= 0:
            raise AppError("total_vram_gb must be positive", status_code=400, code="VALIDATION_ERROR")
        cpu_cores = parse_positive_int(details.get("cpu_cores"), "cpu_cores")
        ram_gb = parse_positive_int(details.get("ram_gb"), "ram_gb")
        storage_gb = parse_positive_int(details.get("storage_gb"), "storage_gb")
        max_hours = parse_positive_int(details.get("max_compute_duration_hours", 24), "max_compute_duration_hours")
        priorities = str(details.get("allowed_priorities", "low,normal,high,urgent")).strip() or "low,normal,high,urgent"

        db.session.add(
            ComputeResourceDetail(
                resource_id=resource.id,
                gpu_model=gpu_model,
                total_gpu_count=gpu_count,
                remaining_gpu_count=gpu_count,
                vram_per_gpu_gb=vram_per_gpu,
                total_vram_gb=total_vram,
                remaining_vram_gb=total_vram,
                total_cpu_cores=cpu_cores,
                remaining_cpu_cores=cpu_cores,
                total_ram_gb=ram_gb,
                remaining_ram_gb=ram_gb,
                total_storage_gb=storage_gb,
                remaining_storage_gb=storage_gb,
                max_compute_duration_hours=max_hours,
                allowed_priorities=priorities[:120],
            )
        )

    elif domain.slug == "ev_charging":
        station_name = require_non_empty_string(details.get("station_name") or title, "station_name", max_length=160)
        connector_type = require_non_empty_string(details.get("connector_type"), "connector_type", max_length=40)
        try:
            power_kw = float(details.get("power_capacity_kw"))
        except (TypeError, ValueError):
            raise AppError("power_capacity_kw must be a positive number", status_code=400, code="VALIDATION_ERROR")
        if power_kw <= 0:
            raise AppError("power_capacity_kw must be greater than zero", status_code=400, code="VALIDATION_ERROR")
        default_mins = parse_positive_int(details.get("default_duration_minutes", 60), "default_duration_minutes")

        db.session.add(
            EvChargingDetail(
                resource_id=resource.id,
                station_name=station_name,
                connector_type=connector_type,
                power_capacity_kw=power_kw,
                default_duration_minutes=default_mins,
            )
        )
        units = _build_units_from_payload(
            resource.id,
            "charging_port",
            details.get("ports") or details.get("units"),
            "PORT",
            default_count=int(details.get("port_count", 2)),
            is_ev_compatible=True,
            power_kw=power_kw,
        )
        db.session.add_all(units)

    elif domain.slug == "lab_equipment":
        lab_name = require_non_empty_string(details.get("laboratory_name"), "laboratory_name", max_length=160)
        eq_cat = require_non_empty_string(details.get("equipment_category"), "equipment_category", max_length=80)
        supervisor = require_non_empty_string(details.get("supervisor_name"), "supervisor_name", max_length=120)
        max_mins = parse_positive_int(details.get("max_usage_minutes", 180), "max_usage_minutes")

        db.session.add(
            LabEquipmentDetail(
                resource_id=resource.id,
                laboratory_name=lab_name,
                equipment_category=eq_cat,
                supervisor_name=supervisor,
                max_usage_minutes=max_mins,
            )
        )
        raw_eq = details.get("equipment_units") or details.get("units")
        if not raw_eq and details.get("equipment_id"):
            raw_eq = [{"unit_code": str(details["equipment_id"]), "label": title}]
        units = _build_units_from_payload(
            resource.id,
            "lab_equipment",
            raw_eq,
            "LAB",
            default_count=int(details.get("unit_count", 1)),
        )
        db.session.add_all(units)

    elif domain.slug == "smart_parking":
        facility = require_non_empty_string(details.get("facility_name") or title, "facility_name", max_length=160)
        zone = require_non_empty_string(details.get("parking_zone"), "parking_zone", max_length=60)
        vehicle_type = normalize_parking_vehicle_type(details.get("vehicle_type", "car"), allow_any=True)
        is_ev = bool(details.get("is_ev_compatible", False))

        db.session.add(
            ParkingFacilityDetail(
                resource_id=resource.id,
                facility_name=facility,
                parking_zone=zone,
                vehicle_type=vehicle_type,
                is_ev_compatible=is_ev,
            )
        )
        units = _build_units_from_payload(
            resource.id,
            "parking_slot",
            details.get("slots") or details.get("units"),
            f"SLOT-{zone[:4].upper()}",
            default_count=int(details.get("slot_count", 5)),
            is_ev_compatible=is_ev,
        )
        db.session.add_all(units)

    elif domain.slug == "warehouse_logistics":
        wh_name = require_non_empty_string(details.get("warehouse_name") or title, "warehouse_name", max_length=160)
        cargo = details.get("supported_cargo_types", "General Freight")
        if isinstance(cargo, list):
            cargo = ", ".join(str(c).strip() for c in cargo if str(c).strip())
        cargo_str = require_non_empty_string(cargo, "supported_cargo_types", max_length=255)
        dock_cap = parse_positive_int(details.get("dock_capacity", 10), "dock_capacity")
        load_mins = parse_positive_int(details.get("default_loading_minutes", 45), "default_loading_minutes")
        unload_mins = parse_positive_int(details.get("default_unloading_minutes", 45), "default_unloading_minutes")

        db.session.add(
            WarehouseDockDetail(
                resource_id=resource.id,
                warehouse_name=wh_name,
                supported_cargo_types=cargo_str,
                dock_capacity=dock_cap,
                default_loading_minutes=load_mins,
                default_unloading_minutes=unload_mins,
            )
        )
        units = _build_units_from_payload(
            resource.id,
            "warehouse_dock",
            details.get("docks") or details.get("units"),
            "DOCK",
            default_count=int(details.get("dock_count", 2)),
        )
        db.session.add_all(units)

    record_audit_log(
        provider_user.id,
        "resource.created",
        "resource",
        resource.id,
        {"domain": domain.slug, "title": title},
    )
    db.session.commit()
    return resource.to_dict(include_units=True)


def list_resources(filters: dict | None = None) -> list[dict]:
    sweep_all_expired_holds()
    filters = filters or {}

    query = select(Resource).join(DomainCategory, Resource.domain_id == DomainCategory.id)

    status = (filters.get("status") or "active").strip().lower()
    if status == "completed":
        query = query.where(Resource.status == "active")
    elif status != "all":
        query = query.where(Resource.status == status)

    domain_slug = (filters.get("domain") or filters.get("domain_slug") or "").strip().lower()
    if domain_slug:
        query = query.where(DomainCategory.slug == domain_slug)

    search = (filters.get("search") or filters.get("q") or "").strip()
    if search:
        pattern = f"%{search}%"
        query = query.where(
            or_(
                Resource.title.ilike(pattern),
                Resource.description.ilike(pattern),
                Resource.location.ilike(pattern),
            )
        )

    location = (filters.get("location") or "").strip()
    if location:
        query = query.where(Resource.location.ilike(f"%{location}%"))

    query = query.order_by(Resource.created_at.desc())
    resources = db.session.execute(query).scalars().all()
    current_ist = now_kolkata()
    if status != "all":
        resources = [r for r in resources if get_effective_resource_status(r, now=current_ist) == status]
    unit_summaries = compute_live_unit_summaries(resources)
    results = []
    for r in resources:
        item = r.to_dict(include_units=True)
        if r.id in unit_summaries:
            item["unit_summary"] = unit_summaries[r.id]
        results.append(item)
    return results


def get_resource_detail(resource_id: uuid.UUID, params: dict | None = None) -> dict:
    snapshot = get_resource_time_window_availability(resource_id, params=params, expire_first=True)
    resource = db.session.get(Resource, resource_id)
    if resource is None:
        raise AppError("Resource not found", status_code=404, code="RESOURCE_NOT_FOUND")
    payload = resource.to_dict(include_units=True)
    if snapshot.get("units"):
        payload["units"] = snapshot["units"]
        if snapshot.get("slot_start"):
            maint_count = sum(1 for u in snapshot["units"] if u.get("status") != "available")
            payload["unit_summary"] = {
                "total_units": len(snapshot["units"]),
                "available_units": snapshot["available_units_count"],
                "reserved_units": snapshot["reserved_units_count"],
                "maintenance_units": maint_count,
                "checked_at": snapshot["checked_at"],
            }
        else:
            summaries = compute_live_unit_summaries([resource])
            if resource.id in summaries:
                payload["unit_summary"] = summaries[resource.id]
    payload["reconciliation"] = snapshot
    return payload


def update_resource(provider_user: User, resource_id: uuid.UUID, data: dict) -> dict:
    if not isinstance(data, dict):
        raise AppError("Invalid JSON request body", status_code=400, code="INVALID_PAYLOAD")
    provider = require_approved_provider(provider_user)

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
        if resource.provider_id != provider.id:
            db.session.rollback()
            raise AppError("You can only manage your own resources", status_code=403, code="FORBIDDEN")

        expire_stale_resource_holds_in_tx(resource)

        if "title" in data:
            resource.title = require_non_empty_string(data["title"], "Resource title", max_length=200)
        if "description" in data:
            resource.description = require_non_empty_string(data["description"], "Description", max_length=5000)
        if "location" in data:
            resource.location = require_non_empty_string(data["location"], "Location", max_length=255)
        if "requires_approval" in data:
            resource.requires_approval = bool(data["requires_approval"])
        if "price_per_unit" in data and data["price_per_unit"] is not None:
            try:
                price = float(data["price_per_unit"])
            except (TypeError, ValueError):
                raise AppError("price_per_unit must be a number", status_code=400, code="VALIDATION_ERROR")
            if price < 0:
                raise AppError("price_per_unit cannot be negative", status_code=400, code="VALIDATION_ERROR")
            resource.price_per_unit = round(price, 2)
        if "status" in data:
            new_status = str(data["status"]).strip().lower()
            if new_status not in {"active", "inactive", "maintenance"}:
                raise AppError("Invalid resource status", status_code=400, code="VALIDATION_ERROR")
            resource.status = new_status

        if "capacity" in data and resource.allocation_strategy == "quantity":
            new_cap = parse_positive_int(data["capacity"], "capacity")
            avail = db.session.get(ResourceAvailability, resource.id)
            allocated = avail.total_capacity - avail.remaining_capacity
            if new_cap < allocated:
                raise AppError(
                    f"Cannot reduce capacity below {allocated} currently held or confirmed units",
                    status_code=409,
                    code="CAPACITY_BELOW_ALLOCATED",
                )
            avail.total_capacity = new_cap
            avail.remaining_capacity = new_cap - allocated
            avail.updated_at = utcnow()
            if resource.legacy_event_id:
                ev = db.session.get(Event, resource.legacy_event_id)
                if ev:
                    ev.capacity = new_cap
                    ev.remaining_seats = avail.remaining_capacity

        if "unit_status_updates" in data and isinstance(data["unit_status_updates"], list):
            for upd in data["unit_status_updates"]:
                uid = upd.get("unit_id")
                u_status = str(upd.get("status", "")).strip().lower()
                if u_status not in {"available", "maintenance", "inactive"}:
                    raise AppError("Invalid unit status", status_code=400, code="VALIDATION_ERROR")
                unit = db.session.get(ResourceUnit, uuid.UUID(str(uid)))
                if unit and unit.resource_id == resource.id:
                    unit.status = u_status

        if resource.parking_detail is not None:
            det_payload = data.get("details") if isinstance(data.get("details"), dict) else data
            if "vehicle_type" in det_payload and det_payload["vehicle_type"] is not None:
                resource.parking_detail.vehicle_type = normalize_parking_vehicle_type(
                    det_payload["vehicle_type"], allow_any=True
                )
            if "parking_zone" in det_payload and det_payload["parking_zone"] is not None:
                resource.parking_detail.parking_zone = require_non_empty_string(
                    det_payload["parking_zone"], "parking_zone", max_length=60
                )
            if "is_ev_compatible" in det_payload and det_payload["is_ev_compatible"] is not None:
                resource.parking_detail.is_ev_compatible = bool(det_payload["is_ev_compatible"])

        record_audit_log(provider_user.id, "resource.updated", "resource", resource.id, {"status": resource.status})
        db.session.commit()
        return resource.to_dict(include_units=True)
    except AppError:
        raise
    except Exception:
        db.session.rollback()
        raise


def delete_resource(provider_user: User, resource_id: uuid.UUID) -> None:
    provider = require_approved_provider(provider_user)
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
        if resource.provider_id != provider.id:
            db.session.rollback()
            raise AppError("You can only delete your own resources", status_code=403, code="FORBIDDEN")

        expire_stale_resource_holds_in_tx(resource)
        legacy_event = None
        if resource.legacy_event_id:
            legacy_event = (
                db.session.execute(
                    select(Event)
                    .where(Event.id == resource.legacy_event_id)
                    .with_for_update()
                    .execution_options(populate_existing=True)
                )
                .scalar_one_or_none()
            )
            if legacy_event is not None:
                expire_stale_holds_for_event_in_tx(legacy_event)

        active_holds = db.session.execute(
            select(func.count(ResourceHold.id)).where(
                ResourceHold.resource_id == resource.id, ResourceHold.status == "active"
            )
        ).scalar_one()
        legacy_active_holds = 0
        if legacy_event is not None:
            legacy_active_holds = db.session.execute(
                select(func.count(Hold.id)).where(
                    Hold.event_id == legacy_event.id, Hold.status == "active"
                )
            ).scalar_one()
        total_active_holds = int(active_holds) + int(legacy_active_holds)
        if total_active_holds > 0:
            db.session.rollback()
            raise AppError(
                f"Cannot delete '{resource.title}' because {total_active_holds} active temporary hold(s) are currently awaiting confirmation.",
                status_code=409,
                code="RESOURCE_HAS_ACTIVE_HOLDS",
            )

        confirmed_res_count = db.session.execute(
            select(func.count(Reservation.id)).where(
                Reservation.resource_id == resource.id, Reservation.status == "confirmed"
            )
        ).scalar_one()
        legacy_confirmed_count = 0
        if legacy_event is not None:
            legacy_confirmed_count = db.session.execute(
                select(func.count(Booking.id)).where(
                    Booking.event_id == legacy_event.id, Booking.status == "confirmed"
                )
            ).scalar_one()
        total_confirmed = int(confirmed_res_count) + int(legacy_confirmed_count)
        if total_confirmed > 0:
            db.session.rollback()
            raise AppError(
                f"Cannot delete '{resource.title}' because it has {total_confirmed} confirmed booking(s)/reservation(s). Existing booking history cannot be deleted silently.",
                status_code=409,
                code="RESOURCE_HAS_CONFIRMED_RESERVATIONS",
            )

        res_count = db.session.execute(
            select(func.count(Reservation.id)).where(Reservation.resource_id == resource.id)
        ).scalar_one()
        legacy_booking_count = 0
        if legacy_event is not None:
            legacy_booking_count = db.session.execute(
                select(func.count(Booking.id)).where(Booking.event_id == legacy_event.id)
            ).scalar_one()
        total_history = int(res_count) + int(legacy_booking_count)
        if total_history > 0:
            db.session.rollback()
            raise AppError(
                f"Cannot delete '{resource.title}' because it has {total_history} historical reservation record(s). Switch status to Maintenance or Inactive instead.",
                status_code=409,
                code="RESOURCE_HAS_RESERVATIONS",
            )

        # Clean up non-blocking dependent records safely before deleting Resource (holds have ondelete=RESTRICT)
        db.session.execute(delete(WaitlistEntry).where(WaitlistEntry.resource_id == resource.id))
        group_ids = (
            db.session.execute(select(GroupReservation.id).where(GroupReservation.resource_id == resource.id))
            .scalars()
            .all()
        )
        if group_ids:
            db.session.execute(delete(GroupParticipant).where(GroupParticipant.group_id.in_(group_ids)))
            db.session.execute(delete(GroupReservation).where(GroupReservation.id.in_(group_ids)))

        db.session.execute(delete(ResourceAllocation).where(ResourceAllocation.resource_id == resource.id))
        db.session.execute(delete(ResourceHold).where(ResourceHold.resource_id == resource.id))

        if legacy_event is not None:
            legacy_id = legacy_event.id
            resource.legacy_event_id = None
            db.session.flush()
            db.session.execute(delete(Hold).where(Hold.event_id == legacy_id))
            db.session.delete(legacy_event)

        title = resource.title
        db.session.delete(resource)
        record_audit_log(provider_user.id, "resource.deleted", "resource", resource_id, {"title": title})
        db.session.commit()
    except AppError:
        raise
    except IntegrityError:
        db.session.rollback()
        raise AppError(
            "Cannot delete resource because dependent reservation records still reference it.",
            status_code=409,
            code="RESOURCE_DELETE_CONFLICT",
        )
    except Exception:
        db.session.rollback()
        raise


def get_provider_dashboard(provider_user: User) -> dict:
    sweep_all_expired_holds()
    provider = require_approved_provider(provider_user)

    resources = (
        db.session.execute(
            select(Resource).where(Resource.provider_id == provider.id).order_by(Resource.created_at.desc())
        )
        .scalars()
        .all()
    )
    resource_items = []
    for res in resources:
        snap = reconcile_resource(res.id, expire_first=False)
        item = res.to_dict(include_units=True)
        item["reconciliation"] = snap
        resource_items.append(item)

    res_ids = [r.id for r in resources]
    legacy_event_ids = [r.legacy_event_id for r in resources if r.legacy_event_id]
    active_holds = 0
    confirmed_reservations = 0
    cancelled_reservations = 0
    if res_ids:
        active_holds = db.session.execute(
            select(func.count(ResourceHold.id)).where(
                ResourceHold.resource_id.in_(res_ids), ResourceHold.status == "active"
            )
        ).scalar_one()
        confirmed_reservations = db.session.execute(
            select(func.count(Reservation.id)).where(
                Reservation.resource_id.in_(res_ids), Reservation.status == "confirmed"
            )
        ).scalar_one()
        cancelled_reservations = db.session.execute(
            select(func.count(Reservation.id)).where(
                Reservation.resource_id.in_(res_ids), Reservation.status == "cancelled"
            )
        ).scalar_one()
    if legacy_event_ids:
        active_holds += db.session.execute(
            select(func.count(Hold.id)).where(
                Hold.event_id.in_(legacy_event_ids), Hold.status == "active"
            )
        ).scalar_one()
        confirmed_reservations += db.session.execute(
            select(func.count(Booking.id)).where(
                Booking.event_id.in_(legacy_event_ids), Booking.status == "confirmed"
            )
        ).scalar_one()
        cancelled_reservations += db.session.execute(
            select(func.count(Booking.id)).where(
                Booking.event_id.in_(legacy_event_ids), Booking.status == "cancelled"
            )
        ).scalar_one()

    return {
        "provider": provider.to_dict(),
        "summary": {
            "total_resources": len(resource_items),
            "active_resources": sum(1 for r in resource_items if r["status"] == "active"),
            "completed_resources": sum(1 for r in resource_items if r["status"] == "completed"),
            "active_holds": int(active_holds),
            "confirmed_reservations": int(confirmed_reservations),
            "cancelled_reservations": int(cancelled_reservations),
        },
        "resources": resource_items,
    }


def get_provider_reservations(provider_user: User) -> list[dict]:
    sweep_all_expired_holds()
    provider = require_approved_provider(provider_user)
    rows = (
        db.session.execute(
            select(Reservation)
            .join(Resource, Reservation.resource_id == Resource.id)
            .where(Resource.provider_id == provider.id)
            .order_by(Reservation.created_at.desc())
        )
        .scalars()
        .all()
    )
    items = [row.to_dict() for row in rows]

    owned_events = (
        db.session.execute(
            select(Resource).where(
                Resource.provider_id == provider.id, Resource.legacy_event_id.is_not(None)
            )
        )
        .scalars()
        .all()
    )
    res_by_event_id = {r.legacy_event_id: r for r in owned_events}
    if res_by_event_id:
        legacy_bookings = (
            db.session.execute(
                select(Booking)
                .where(Booking.event_id.in_(list(res_by_event_id.keys())))
                .order_by(Booking.created_at.desc())
            )
            .scalars()
            .all()
        )
        for b in legacy_bookings:
            bd = b.to_dict()
            res = res_by_event_id.get(b.event_id)
            items.append(
                {
                    "id": bd["id"],
                    "reference_code": bd["reference_code"],
                    "user_id": bd["user_id"],
                    "user_name": b.user.full_name if b.user else None,
                    "user_email": b.user.email if b.user else None,
                    "resource_id": str(res.id) if res else None,
                    "resource_title": bd.get("event_name") or (res.title if res else None),
                    "quantity": bd["quantity"],
                    "total_price": round(float(res.price_per_unit or 0.0) * bd["quantity"], 2) if res else 0.0,
                    "slot_start": bd.get("event_date"),
                    "slot_end": None,
                    "status": bd["status"],
                    "approval_status": "not_required",
                    "checked_in_at": bd.get("checked_in_at"),
                    "created_at": bd["created_at"],
                }
            )
        items.sort(key=lambda item: item.get("created_at") or "", reverse=True)

    return items
