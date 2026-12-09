from datetime import timedelta
from app.utils.time import utcnow


def _create_provider_resource(client, headers, domain_slug, title, details, requires_approval=False):
    res = client.post(
        "/api/resources",
        headers=headers,
        json={
            "domain_slug": domain_slug,
            "title": title,
            "description": f"{title} detailed spec",
            "location": "Bengaluru",
            "requires_approval": requires_approval,
            "price_per_unit": 25,
            "details": details,
        },
    )
    assert res.status_code == 201, res.get_json()
    return res.get_json()["data"]["resource"]


def test_event_seat_map_prevents_double_booking_and_restores_on_cancel(client, register_and_login):
    _, org_h = register_and_login("Org", "org-seat@example.com", role="organizer")
    _, u1_h = register_and_login("User 1", "u1-seat@example.com", role="consumer")
    _, u2_h = register_and_login("User 2", "u2-seat@example.com", role="consumer")

    ev_res = client.post(
        "/api/events",
        headers=org_h,
        json={
            "name": "Seat Map Conf",
            "description": "Venue seating test",
            "location": "Hall 1",
            "event_date": (utcnow() + timedelta(days=5)).isoformat(),
            "capacity": 12,
        },
    )
    assert ev_res.status_code == 201
    event_id = ev_res.get_json()["data"]["event"]["id"]

    # Hold specific seats A1 and A2
    h1 = client.post(
        f"/api/events/{event_id}/holds",
        headers=u1_h,
        json={"quantity": 2, "seat_labels": ["A1", "A2"]},
    )
    assert h1.status_code == 201
    hold1_id = h1.get_json()["data"]["hold"]["id"]

    # Seat map shows A1 & A2 held
    smap = client.get(f"/api/events/{event_id}/seat-map")
    assert smap.status_code == 200
    seat_states = {s["label"]: s["state"] for s in smap.get_json()["data"]["seat_map"]["seats"]}
    assert seat_states["A1"] == "held"
    assert seat_states["A2"] == "held"
    assert seat_states["A3"] == "available"

    # Second user cannot hold A2 while held
    h2_conflict = client.post(
        f"/api/events/{event_id}/holds",
        headers=u2_h,
        json={"quantity": 1, "seat_labels": ["A2"]},
    )
    assert h2_conflict.status_code == 409
    assert h2_conflict.get_json()["code"] == "SEAT_ALREADY_TAKEN"

    # Cancel hold1 releases A2 so User 2 can claim A2
    c1 = client.post(f"/api/holds/{hold1_id}/cancel", headers=u1_h)
    assert c1.status_code == 200

    h2_ok = client.post(
        f"/api/events/{event_id}/holds",
        headers=u2_h,
        json={"quantity": 1, "seat_labels": ["A2"]},
    )
    assert h2_ok.status_code == 201


def test_smart_waitlist_release_notify_and_claim(client, register_and_login):
    _, prov_h = register_and_login("Provider", "prov-wl@example.com", role="provider")
    _, u1_h = register_and_login("First", "u1-wl@example.com", role="consumer")
    _, u2_h = register_and_login("Second", "u2-wl@example.com", role="consumer")

    resource = _create_provider_resource(
        client,
        prov_h,
        "event_booking",
        "AI Safety Forum",
        {
            "event_type": "conference",
            "ticket_category": "Standard",
            "event_date": (utcnow() + timedelta(days=3)).isoformat(),
            "capacity": 2,
        },
    )
    rid = resource["id"]

    # User 1 takes all 2 seats & confirms
    hold = client.post(f"/api/resources/{rid}/holds", headers=u1_h, json={"quantity": 2}).get_json()["data"]["hold"]
    conf = client.post(
        f"/api/reservations/holds/{hold['id']}/confirm",
        headers={**u1_h, "Idempotency-Key": "wl-confirm-1"},
    )
    assert conf.status_code == 200
    resv_id = conf.get_json()["data"]["reservation"]["id"]

    # User 2 joins waitlist for 1 seat
    wl = client.post(f"/api/resources/{rid}/waitlist", headers=u2_h, json={"requested_quantity": 1})
    assert wl.status_code == 201
    wl_id = wl.get_json()["data"]["waitlist"]["id"]

    # User 1 cancels reservation -> triggers waitlist offer & notification for User 2
    cancel_res = client.post(f"/api/reservations/{resv_id}/cancel", headers=u1_h)
    assert cancel_res.status_code == 200

    my_wl = client.get("/api/waitlist/my", headers=u2_h).get_json()["data"]["waitlist"]
    assert my_wl[0]["status"] == "offered"

    notes = client.get("/api/notifications", headers=u2_h).get_json()["data"]["notifications"]
    assert any(n["event_type"] == "waitlist_available" for n in notes)

    # User 2 claims waitlist offer into an active hold
    claim = client.post(f"/api/waitlist/{wl_id}/claim", headers=u2_h, json={})
    assert claim.status_code == 201
    assert claim.get_json()["data"]["hold"]["quantity"] == 1


def test_group_reservation_lifecycle(client, register_and_login):
    _, prov_h = register_and_login("Provider", "prov-grp@example.com", role="provider")
    _, c_h = register_and_login("Creator", "creator-grp@example.com", role="consumer")
    _, p_h = register_and_login("Member", "member-grp@example.com", role="consumer")

    resource = _create_provider_resource(
        client,
        prov_h,
        "event_booking",
        "Robotics Summit",
        {
            "event_type": "workshop",
            "ticket_category": "Team",
            "event_date": (utcnow() + timedelta(days=4)).isoformat(),
            "capacity": 10,
        },
    )

    grp_res = client.post(
        "/api/groups",
        headers=c_h,
        json={
            "resource_id": resource["id"],
            "group_name": "Lab Team Alpha",
            "total_seats": 3,
            "participant_emails": ["member-grp@example.com"],
        },
    )
    assert grp_res.status_code == 201
    grp_id = grp_res.get_json()["data"]["group"]["id"]

    resp = client.post(f"/api/groups/{grp_id}/respond", headers=p_h, json={"decision": "confirmed"})
    assert resp.status_code == 200

    confirm = client.post(
        f"/api/groups/{grp_id}/confirm",
        headers={**c_h, "Idempotency-Key": "grp-confirm-1"},
    )
    assert confirm.status_code == 200
    assert confirm.get_json()["data"]["group"]["status"] == "confirmed"


def test_flexible_reschedule_preserves_original_on_conflict(client, register_and_login):
    _, prov_h = register_and_login("EV Prov", "prov-ev@example.com", role="provider")
    _, u1_h = register_and_login("Driver 1", "drv1@example.com", role="consumer")
    _, u2_h = register_and_login("Driver 2", "drv2@example.com", role="consumer")

    resource = _create_provider_resource(
        client,
        prov_h,
        "ev_charging",
        "HyperCharge Station",
        {
            "station_name": "HyperCharge Hub",
            "connector_type": "CCS2",
            "power_capacity_kw": 150,
            "port_count": 1,
        },
    )
    unit_id = resource["units"][0]["id"]
    slot1 = (utcnow() + timedelta(hours=4)).replace(minute=0, second=0, microsecond=0)
    slot2 = slot1 + timedelta(hours=3)
    slot3 = slot1 + timedelta(hours=6)

    # Driver 1 books slot1
    h1 = client.post(
        f"/api/resources/{resource['id']}/holds",
        headers=u1_h,
        json={"unit_id": unit_id, "slot_start": slot1.isoformat(), "duration_minutes": 60},
    ).get_json()["data"]["hold"]
    r1 = client.post(
        f"/api/reservations/holds/{h1['id']}/confirm",
        headers={**u1_h, "Idempotency-Key": "ev-resched-1"},
    ).get_json()["data"]["reservation"]

    # Driver 2 books slot2
    h2 = client.post(
        f"/api/resources/{resource['id']}/holds",
        headers=u2_h,
        json={"unit_id": unit_id, "slot_start": slot2.isoformat(), "duration_minutes": 60},
    ).get_json()["data"]["hold"]
    client.post(f"/api/reservations/holds/{h2['id']}/confirm", headers={**u2_h, "Idempotency-Key": "ev-resched-2"})

    # Driver 1 tries rescheduling into occupied slot2 -> rejected, original slot1 preserved
    bad = client.post(
        f"/api/reservations/{r1['id']}/reschedule",
        headers=u1_h,
        json={"slot_start": slot2.isoformat(), "duration_minutes": 60},
    )
    assert bad.status_code == 409

    # Driver 1 reschedules into free slot3 -> succeeds
    ok = client.post(
        f"/api/reservations/{r1['id']}/reschedule",
        headers=u1_h,
        json={"slot_start": slot3.isoformat(), "duration_minutes": 60},
    )
    assert ok.status_code == 200
    assert ok.get_json()["data"]["reservation"]["rescheduled_count"] == 1


def test_approval_workflow_maintenance_and_qr_checkin_single_use(client, register_and_login):
    _, prov_h = register_and_login("Lab Owner", "lab-owner@example.com", role="provider")
    _, other_prov_h = register_and_login("Other Prov", "other-prov@example.com", role="provider")
    _, user_h = register_and_login("Researcher", "res-user@example.com", role="consumer")

    lab_res = _create_provider_resource(
        client,
        prov_h,
        "lab_equipment",
        "TEM Electron Microscope",
        {
            "laboratory_name": "NanoLab",
            "equipment_category": "Electron Microscopy",
            "supervisor_name": "Dr. Bose",
            "max_usage_minutes": 180,
            "unit_count": 1,
        },
        requires_approval=True,
    )
    unit_id = lab_res["units"][0]["id"]
    slot = (utcnow() + timedelta(hours=5)).replace(minute=0, second=0, microsecond=0)

    hold = client.post(
        f"/api/resources/{lab_res['id']}/holds",
        headers=user_h,
        json={"unit_id": unit_id, "slot_start": slot.isoformat(), "duration_minutes": 60},
    ).get_json()["data"]["hold"]
    conf = client.post(
        f"/api/reservations/holds/{hold['id']}/confirm",
        headers={**user_h, "Idempotency-Key": "lab-appr-1"},
    ).get_json()["data"]["reservation"]

    assert conf["approval_status"] == "pending_approval"

    # Other provider cannot approve
    forbidden = client.post(
        f"/api/provider/reservations/{conf['id']}/decision",
        headers=other_prov_h,
        json={"decision": "approved"},
    )
    assert forbidden.status_code == 403

    # Check-in rejected before approval (token is not issued yet, reference code blocked with 409)
    assert conf["checkin_token"] is None
    early_qr = client.post("/api/checkin/verify", headers=prov_h, json={"token": conf["reference_code"]})
    assert early_qr.status_code == 409

    # Owner approves
    approved = client.post(
        f"/api/provider/reservations/{conf['id']}/decision",
        headers=prov_h,
        json={"decision": "approved"},
    )
    assert approved.status_code == 200
    token = approved.get_json()["data"]["reservation"]["checkin_token"]

    # QR Check-in succeeds once and rejects duplicate scan
    chk1 = client.post("/api/checkin/verify", headers=prov_h, json={"token": token})
    assert chk1.status_code == 200
    chk2 = client.post("/api/checkin/verify", headers=prov_h, json={"token": token})
    assert chk2.status_code == 409

    # Maintenance blocks new holds & alerts affected reservation owner
    maint = client.post(
        f"/api/provider/resources/{lab_res['id']}/maintenance",
        headers=prov_h,
        json={"enabled": True, "reason": "Vacuum calibration"},
    )
    assert maint.status_code == 200
    blocked_hold = client.post(
        f"/api/resources/{lab_res['id']}/holds",
        headers=user_h,
        json={"unit_id": unit_id, "slot_start": (slot + timedelta(hours=3)).isoformat(), "duration_minutes": 60},
    )
    assert blocked_hold.status_code in (400, 409)


def test_recommendations_demand_and_green_analytics(client, register_and_login):
    _, prov_h = register_and_login("Green Prov", "prov-green@example.com", role="provider")
    _, user_h = register_and_login("Consumer", "cons-green@example.com", role="consumer")

    ev_res = _create_provider_resource(
        client,
        prov_h,
        "ev_charging",
        "Solar EV Hub",
        {"station_name": "Solar EV Hub", "connector_type": "CCS2", "power_capacity_kw": 120, "port_count": 2},
    )
    slot = (utcnow() + timedelta(hours=2)).replace(minute=0, second=0, microsecond=0)
    h = client.post(
        f"/api/resources/{ev_res['id']}/holds",
        headers=user_h,
        json={"unit_id": ev_res["units"][0]["id"], "slot_start": slot.isoformat(), "duration_minutes": 30},
    ).get_json()["data"]["hold"]
    client.post(f"/api/reservations/holds/{h['id']}/confirm", headers={**user_h, "Idempotency-Key": "green-confirm-1"})

    recs = client.get("/api/recommendations", headers=user_h).get_json()["data"]
    assert "not ML" in recs["methodology"]
    assert len(recs["recommendations"]) >= 1
    assert recs["recommendations"][0]["reasons"]

    demand = client.get("/api/analytics/demand", headers=prov_h).get_json()["data"]
    assert "historical_statistics" in demand
    assert "forecast" in demand

    green = client.get("/api/analytics/green", headers=prov_h).get_json()["data"]
    assert green["scheduled_ev_energy_kwh"] == 60.0
