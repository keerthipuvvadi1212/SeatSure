from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import pytest
from app.extensions import db
from app.models.domain import Resource
from app.models.domain_details import EventDetail
from app.models.event import Event
from app.utils.time import IST_TZ, compute_event_display_status, now_kolkata


@pytest.mark.unit
def test_compute_event_display_status_past_ongoing_upcoming_kolkata():
    kolkata = ZoneInfo("Asia/Kolkata")
    ref_now = datetime(2026, 12, 12, 21, 32, 0, tzinfo=kolkata)

    # Past event (Dec 10, 2026) -> completed
    past_dt = datetime(2026, 12, 10, 21, 1, 0, tzinfo=kolkata)
    assert compute_event_display_status("active", past_dt, now=ref_now) == "completed"

    # Past event stored in UTC equivalent (Dec 10 15:31Z == Dec 10 21:01 IST) -> completed
    past_utc = datetime(2026, 12, 10, 15, 31, 0, tzinfo=ZoneInfo("UTC"))
    assert compute_event_display_status("active", past_utc, now=ref_now) == "completed"

    # Ongoing event (started 20:00 IST, ends 23:00 IST while now is 21:32 IST) -> active
    ongoing_start = datetime(2026, 12, 12, 20, 0, 0, tzinfo=kolkata)
    ongoing_end = datetime(2026, 12, 12, 23, 0, 0, tzinfo=kolkata)
    assert compute_event_display_status("active", ongoing_start, end_date=ongoing_end, now=ref_now) == "active"

    # Upcoming event -> active
    upcoming_dt = datetime(2026, 12, 15, 18, 0, 0, tzinfo=kolkata)
    assert compute_event_display_status("active", upcoming_dt, now=ref_now) == "active"

    # Maintenance / inactive remain unchanged
    assert compute_event_display_status("maintenance", past_dt, now=ref_now) == "maintenance"
    assert compute_event_display_status("inactive", upcoming_dt, now=ref_now) == "inactive"


def test_event_lifecycle_status_consistency_across_apis(app, client, register_and_login):
    _, prov_headers = register_and_login("Event Prov", "ev-status-prov@example.com", role="provider")
    _, cons_headers = register_and_login("Event Buyer", "ev-status-buyer@example.com", role="consumer")

    future_dt = (now_kolkata() + timedelta(days=5)).isoformat()
    near_future_dt = (now_kolkata() + timedelta(days=2)).isoformat()

    past_res = client.post(
        "/api/resources",
        headers=prov_headers,
        json={
            "domain_slug": "event_booking",
            "title": "Tech Fest 2026",
            "description": "Completed fest",
            "location": "Hyderabad",
            "details": {"event_type": "college_fest", "ticket_category": "General", "event_date": near_future_dt, "capacity": 100},
        },
    )
    assert past_res.status_code == 201
    past_res_id = past_res.get_json()["data"]["resource"]["id"]

    upcoming_res = client.post(
        "/api/resources",
        headers=prov_headers,
        json={
            "domain_slug": "event_booking",
            "title": "Future Summit 2027",
            "description": "Upcoming summit",
            "location": "Bengaluru",
            "details": {"event_type": "conference", "ticket_category": "VIP", "event_date": future_dt, "capacity": 120},
        },
    )
    assert upcoming_res.status_code == 201
    upcoming_res_id = upcoming_res.get_json()["data"]["resource"]["id"]

    # Non-event domain must remain completely unaffected
    park_res = client.post(
        "/api/resources",
        headers=prov_headers,
        json={
            "domain_slug": "smart_parking",
            "title": "Central Garage",
            "description": "24/7 parking",
            "location": "Zone A",
            "details": {"facility_name": "Central", "parking_zone": "A1", "vehicle_type": "car", "slot_count": 4},
        },
    )
    assert park_res.status_code == 201

    # Backdate Tech Fest 2026 in DB to Dec 10, 2026 IST without altering Resource.status
    with app.app_context():
        past_ist = datetime(2026, 12, 10, 21, 1, 0, tzinfo=IST_TZ)
        r = db.session.get(Resource, past_res_id)
        ed = db.session.get(EventDetail, r.id)
        ev = db.session.get(Event, r.legacy_event_id)
        ed.event_date = past_ist
        ev.event_date = past_ist
        db.session.commit()

    # 1. Domain active counts reflect only active upcoming/ongoing events
    domains = client.get("/api/domains").get_json()["data"]["domains"]
    ev_dom = next(d for d in domains if d["slug"] == "event_booking")
    park_dom = next(d for d in domains if d["slug"] == "smart_parking")
    assert ev_dom["active_resource_count"] == 1
    assert park_dom["active_resource_count"] == 1

    # 2. Resource filtering consistency
    active_events = client.get("/api/resources?domain=event_booking&status=active").get_json()["data"]["resources"]
    assert [r["id"] for r in active_events] == [upcoming_res_id]

    completed_events = client.get("/api/resources?domain=event_booking&status=completed").get_json()["data"]["resources"]
    assert len(completed_events) == 1
    assert completed_events[0]["id"] == past_res_id
    assert completed_events[0]["status"] == "completed"

    all_events = client.get("/api/resources?domain=event_booking&status=all").get_json()["data"]["resources"]
    status_by_id = {r["id"]: r["status"] for r in all_events}
    assert status_by_id == {past_res_id: "completed", upcoming_res_id: "active"}

    # 3. Provider Dashboard summary & table statuses stay consistent
    dash = client.get("/api/provider/dashboard", headers=prov_headers).get_json()["data"]
    assert dash["summary"]["total_resources"] == 3
    assert dash["summary"]["active_resources"] == 2
    assert dash["summary"]["completed_resources"] == 1
    dash_statuses = {r["id"]: r["status"] for r in dash["resources"]}
    assert dash_statuses[past_res_id] == "completed"
    assert dash_statuses[upcoming_res_id] == "active"

    # 4. Recommendations exclude completed events
    recs = client.get("/api/recommendations", headers=cons_headers).get_json()["data"]["recommendations"]
    rec_ids = {r["resource"]["id"] for r in recs}
    assert past_res_id not in rec_ids
    assert upcoming_res_id in rec_ids

    # 5. Legacy /api/events status + upcoming filter consistency
    all_legacy = client.get("/api/events").get_json()["data"]["events"]
    legacy_statuses = {e["name"]: e["status"] for e in all_legacy}
    assert legacy_statuses["Tech Fest 2026"] == "completed"
    assert legacy_statuses["Future Summit 2027"] == "active"

    upcoming_legacy = client.get("/api/events?upcoming=true").get_json()["data"]["events"]
    assert [e["name"] for e in upcoming_legacy] == ["Future Summit 2027"]
