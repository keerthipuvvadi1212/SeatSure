from collections import Counter
from datetime import timedelta
from sqlalchemy import func, select
from app.extensions import db
from app.models.domain import DomainCategory, Resource, ResourceAvailability
from app.models.domain_details import ComputeResourceDetail, EvChargingDetail
from app.models.reservation import Reservation
from app.models.user import User, canonicalize_role
from app.services.reservation_engine.expiration_engine import sweep_all_expired_holds
from app.services.reservation_engine.reconciliation_engine import compute_live_unit_summaries
from app.utils.time import get_effective_resource_status, now_kolkata, utcnow


def get_resource_recommendations(user: User | None, filters: dict | None = None) -> dict:
    """
    Rule-based multi-factor resource recommendations (explicitly NOT machine learning).
    Scores active resources using live availability, user history, location, and compatibility.
    """
    filters = filters or {}
    preferred_location = (filters.get("location") or "").strip().lower()
    preferred_domain = (filters.get("domain") or "").strip().lower()
    prefer_ev = str(filters.get("prefer_ev", "")).lower() == "true"

    user_past_domains = Counter()
    if user is not None:
        past_res = (
            db.session.execute(
                select(DomainCategory.slug)
                .join(Resource, Resource.domain_id == DomainCategory.id)
                .join(Reservation, Reservation.resource_id == Resource.id)
                .where(Reservation.user_id == user.id)
            )
            .scalars()
            .all()
        )
        user_past_domains.update(past_res)

    sweep_all_expired_holds()
    current_ist = now_kolkata()
    raw_resources = (
        db.session.execute(select(Resource).where(Resource.status == "active"))
        .scalars()
        .all()
    )
    resources = [r for r in raw_resources if get_effective_resource_status(r, now=current_ist) == "active"]
    unit_summaries = compute_live_unit_summaries(resources)

    scored = []
    for res in resources:
        score = 50
        reasons = []
        dom_slug = res.domain.slug if res.domain else ""

        if res.availability and res.availability.total_capacity > 0:
            ratio = res.availability.remaining_capacity / res.availability.total_capacity
            if ratio > 0.5:
                score += 20
                reasons.append(f"High live availability ({int(ratio * 100)}% open)")
            elif ratio > 0:
                score += 10
                reasons.append(f"{res.availability.remaining_capacity} capacity open")
            else:
                score -= 40
                reasons.append("Currently full (waitlist available)")
        elif res.compute_detail and res.compute_detail.total_gpu_count > 0:
            ratio = res.compute_detail.remaining_gpu_count / res.compute_detail.total_gpu_count
            if ratio > 0:
                score += 20
                reasons.append(f"{res.compute_detail.remaining_gpu_count}× {res.compute_detail.gpu_model} ready")
        elif res.id in unit_summaries:
            summary = unit_summaries[res.id]
            avail_units = summary["available_units"]
            total_units = summary["total_units"]
            reserved_units = summary["reserved_units"]
            if avail_units > 0:
                score += 15
                if reserved_units > 0:
                    reasons.append(f"{avail_units} of {total_units} available ({reserved_units} reserved)")
                else:
                    reasons.append(f"{avail_units} of {total_units} ready to schedule")
            else:
                score -= 40
                reasons.append(f"All {total_units} currently reserved (waitlist open)")

        if preferred_domain and dom_slug == preferred_domain:
            score += 20
            reasons.append("Matches selected domain filter")
        if user_past_domains.get(dom_slug, 0) > 0:
            score += 15
            reasons.append("Matches your prior reservation preferences")
        if preferred_location and preferred_location in (res.location or "").lower():
            score += 20
            reasons.append(f"Matches location '{res.location}'")
        if prefer_ev and res.parking_detail and res.parking_detail.is_ev_compatible:
            score += 15
            reasons.append("EV-compatible parking facility")
        if res.price_per_unit == 0:
            reasons.append("Zero reservation fee")

        if not reasons:
            reasons.append("Active verified provider resource")

        res_dict = res.to_dict(include_units=False)
        if res.id in unit_summaries:
            res_dict["unit_summary"] = unit_summaries[res.id]
        scored.append({"resource": res_dict, "score": score, "reasons": reasons})

    scored.sort(key=lambda item: item["score"], reverse=True)
    return {
        "methodology": "Rule-based scoring (availability, user history, location, domain compatibility) — not ML",
        "recommendations": scored[:6],
    }


def get_demand_analytics(actor: User) -> dict:
    """
    Compute historical demand statistics and a simple moving-average projection
    for Admin (global) or Provider (owned resources).
    """
    is_admin = canonicalize_role(actor.role) == "admin"
    res_query = select(Resource)
    if not is_admin and actor.provider_profile:
        res_query = res_query.where(Resource.provider_id == actor.provider_profile.id)

    resources = db.session.execute(res_query).scalars().all()
    res_ids = [r.id for r in resources]

    reservations = []
    if res_ids:
        reservations = (
            db.session.execute(select(Reservation).where(Reservation.resource_id.in_(res_ids)))
            .scalars()
            .all()
        )

    total_res = len(reservations)
    confirmed_res = [r for r in reservations if r.status == "confirmed"]
    cancelled_res = [r for r in reservations if r.status == "cancelled"]
    cancellation_rate = round((len(cancelled_res) / total_res) * 100, 1) if total_res else 0.0

    # Peak hours from reservation timestamps
    hour_counts = Counter(r.created_at.hour for r in reservations if r.created_at)
    peak_hours = [
        {"hour": h, "count": hour_counts.get(h, 0)}
        for h in range(24)
    ]

    # Utilization & underutilized detection
    utilization_items = []
    underutilized = []
    for r in resources:
        util_pct = 0.0
        if r.availability and r.availability.total_capacity > 0:
            used = r.availability.total_capacity - r.availability.remaining_capacity
            util_pct = round((used / r.availability.total_capacity) * 100, 1)
        elif r.compute_detail and r.compute_detail.total_gpu_count > 0:
            used = r.compute_detail.total_gpu_count - r.compute_detail.remaining_gpu_count
            util_pct = round((used / r.compute_detail.total_gpu_count) * 100, 1)
        elif r.units:
            res_count = sum(1 for row in confirmed_res if row.resource_id == r.id)
            util_pct = round(min(100.0, (res_count / max(1, len(r.units))) * 25.0), 1)

        entry = {"resource_id": str(r.id), "title": r.title, "utilization_percent": util_pct}
        utilization_items.append(entry)
        if util_pct < 20.0:
            underutilized.append(entry)

    # 7-day daily trend + simple moving-average projection
    now = utcnow()
    daily_trend = []
    for days_ago in range(6, -1, -1):
        day = (now - timedelta(days=days_ago)).date()
        count = sum(1 for r in reservations if r.created_at and r.created_at.date() == day)
        daily_trend.append({"date": day.isoformat(), "reservations": count})

    avg_daily = round(sum(d["reservations"] for d in daily_trend) / 7.0, 2)

    return {
        "historical_statistics": {
            "total_resources": len(resources),
            "total_reservations": total_res,
            "confirmed_reservations": len(confirmed_res),
            "cancelled_reservations": len(cancelled_res),
            "cancellation_rate_percent": cancellation_rate,
            "daily_trend": daily_trend,
            "peak_hours": peak_hours,
            "resource_utilization": utilization_items,
            "underutilized_resources": underutilized,
        },
        "forecast": {
            "methodology": "7-day historical moving average (statistical projection, not ML)",
            "projected_daily_reservations": avg_daily,
            "projected_next_7_days": round(avg_daily * 7, 1),
        },
    }


def get_green_analytics(actor: User) -> dict:
    """
    Data-grounded sustainability & green utilization metrics.
    Computes only directly measurable values (kWh scheduled, GPU-hours, EV slot share)
    without inventing environmental savings.
    """
    is_admin = canonicalize_role(actor.role) == "admin"
    res_query = select(Resource)
    if not is_admin and actor.provider_profile:
        res_query = res_query.where(Resource.provider_id == actor.provider_profile.id)

    resources = db.session.execute(res_query).scalars().all()
    res_ids = [r.id for r in resources]
    confirmed = []
    if res_ids:
        confirmed = (
            db.session.execute(
                select(Reservation).where(Reservation.resource_id.in_(res_ids), Reservation.status == "confirmed")
            )
            .scalars()
            .all()
        )

    scheduled_ev_kwh = 0.0
    scheduled_gpu_hours = 0.0
    for resv in confirmed:
        meta = resv.metadata_json or {}
        if meta.get("power_capacity_kw") and meta.get("duration_minutes"):
            scheduled_ev_kwh += float(meta["power_capacity_kw"]) * (float(meta["duration_minutes"]) / 60.0)
        if meta.get("gpu_count") and meta.get("compute_duration_hours"):
            scheduled_gpu_hours += float(meta["gpu_count"]) * float(meta["compute_duration_hours"])

    ev_parking_slots = sum(
        sum(1 for u in r.units if u.is_ev_compatible) for r in resources if r.parking_detail
    )
    total_parking_slots = sum(len(r.units) for r in resources if r.parking_detail)

    return {
        "methodology_note": "Calculated strictly from scheduled charger kW × duration, GPU count × hours, and configured EV-compatible units. No fabricated CO2 savings.",
        "scheduled_ev_energy_kwh": round(scheduled_ev_kwh, 2),
        "scheduled_gpu_hours": round(scheduled_gpu_hours, 2),
        "ev_compatible_parking_slots": ev_parking_slots,
        "total_parking_slots": total_parking_slots,
        "ev_parking_share_percent": round((ev_parking_slots / total_parking_slots) * 100, 1) if total_parking_slots else 0.0,
    }
