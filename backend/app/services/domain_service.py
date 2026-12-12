from sqlalchemy import func, or_, select
from app.extensions import db
from app.models.domain import DomainCategory, Resource
from app.models.domain_details import EventDetail
from app.services.seed_service import ensure_base_seed_data
from app.utils.errors import AppError
from app.utils.time import now_kolkata


def list_domains(include_inactive: bool = False) -> list[dict]:
    ensure_base_seed_data()
    query = select(DomainCategory).order_by(DomainCategory.name.asc())
    if not include_inactive:
        query = query.where(DomainCategory.is_active.is_(True))
    domains = db.session.execute(query).scalars().all()
    current_ist = now_kolkata()

    results = []
    for dom in domains:
        if dom.slug == "event_booking":
            active_count = db.session.execute(
                select(func.count(Resource.id))
                .outerjoin(EventDetail, EventDetail.resource_id == Resource.id)
                .where(
                    Resource.domain_id == dom.id,
                    Resource.status == "active",
                    or_(EventDetail.resource_id.is_(None), EventDetail.event_date > current_ist),
                )
            ).scalar_one()
        else:
            active_count = db.session.execute(
                select(func.count(Resource.id)).where(
                    Resource.domain_id == dom.id,
                    Resource.status == "active",
                )
            ).scalar_one()
        results.append({**dom.to_dict(), "active_resource_count": int(active_count)})
    return results


def get_domain_by_slug(slug: str) -> DomainCategory:
    ensure_base_seed_data()
    cleaned = (slug or "").strip().lower()
    domain = db.session.execute(select(DomainCategory).where(DomainCategory.slug == cleaned)).scalar_one_or_none()
    if domain is None:
        raise AppError(f"Domain '{slug}' not found", status_code=404, code="DOMAIN_NOT_FOUND")
    return domain
