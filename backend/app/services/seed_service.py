import uuid
from sqlalchemy import select
from app.extensions import db
from app.models.domain import DomainCategory
from app.models.user import Role

SEED_ROLES = [
    ("consumer", "Reserve resources across SeatSure domains"),
    ("provider", "Publish and manage reservable resources"),
    ("admin", "Platform administrator"),
]

SEED_DOMAINS = [
    {
        "id": uuid.UUID("20000000-0000-0000-0000-000000000001"),
        "slug": "event_booking",
        "name": "Event Booking",
        "description": "Conferences, workshops, college fests, hackathons, seminars, and concerts.",
        "allocation_strategy": "quantity",
        "default_hold_ttl_seconds": 120,
    },
    {
        "id": uuid.UUID("20000000-0000-0000-0000-000000000002"),
        "slug": "ai_gpu_compute",
        "name": "AI & GPU Compute",
        "description": "GPU nodes, VRAM, CPU, RAM, and storage reservations for AI training and compute.",
        "allocation_strategy": "compute",
        "default_hold_ttl_seconds": 120,
    },
    {
        "id": uuid.UUID("20000000-0000-0000-0000-000000000003"),
        "slug": "ev_charging",
        "name": "EV Charging",
        "description": "Fast-charging EV station ports with connector types and timed booking windows.",
        "allocation_strategy": "unique_timeslot",
        "default_hold_ttl_seconds": 120,
    },
    {
        "id": uuid.UUID("20000000-0000-0000-0000-000000000004"),
        "slug": "lab_equipment",
        "name": "Research & Lab Equipment",
        "description": "Shared scientific and engineering laboratory instruments with supervised time slots.",
        "allocation_strategy": "unique_timeslot",
        "default_hold_ttl_seconds": 120,
    },
    {
        "id": uuid.UUID("20000000-0000-0000-0000-000000000005"),
        "slug": "smart_parking",
        "name": "Smart Parking",
        "description": "Zone-based parking slots with vehicle type and EV-compatibility scheduling.",
        "allocation_strategy": "unique_timeslot",
        "default_hold_ttl_seconds": 120,
    },
    {
        "id": uuid.UUID("20000000-0000-0000-0000-000000000006"),
        "slug": "warehouse_logistics",
        "name": "Warehouse & Logistics",
        "description": "Loading and unloading dock scheduling with cargo types and dock capacity.",
        "allocation_strategy": "hybrid_dock",
        "default_hold_ttl_seconds": 120,
    },
]


def ensure_base_seed_data() -> None:
    """Idempotently ensure canonical roles and 6 domain categories exist."""
    existing_roles = {
        r.name for r in db.session.execute(select(Role)).scalars().all()
    }
    for name, desc in SEED_ROLES:
        if name not in existing_roles:
            db.session.add(Role(name=name, description=desc))

    existing_domains = {
        d.slug for d in db.session.execute(select(DomainCategory)).scalars().all()
    }
    for item in SEED_DOMAINS:
        if item["slug"] not in existing_domains:
            db.session.add(
                DomainCategory(
                    id=item["id"],
                    slug=item["slug"],
                    name=item["name"],
                    description=item["description"],
                    allocation_strategy=item["allocation_strategy"],
                    default_hold_ttl_seconds=item["default_hold_ttl_seconds"],
                    is_active=True,
                )
            )
    db.session.commit()
