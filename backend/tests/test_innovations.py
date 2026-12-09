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


def test_ev_charging_dashboard_and_resource_availability_sync(client, app, register_and_login):
    from app.extensions import db
    from app.models.reservation import ResourceAllocation, ResourceHold

    _, prov_h = register_and_login("Sync EV Prov", "prov-sync-ev@example.com", role="provider")
    _, u1_h = register_and_login("EV Driver 1", "u1-sync-ev@example.com", role="consumer")
    _, u2_h = register_and_login("EV Driver 2", "u2-sync-ev@example.com", role="consumer")

    ev_res = _create_provider_resource(
        client,
        prov_h,
        "ev_charging",
        "Sync Grid Fast Hub",
        {
            "station_name": "Sync Grid Fast Hub",
            "connector_type": "CCS2",
            "power_capacity_kw": 180,
            "ports": ["PORT-01", "PORT-02", "PORT-03", "PORT-04"],
        },
    )
    res_id = ev_res["id"]
    port_by_code = {u["unit_code"]: u["id"] for u in ev_res["units"]}

    def _find_rec_item(headers):
        recs = client.get("/api/recommendations?domain=ev_charging", headers=headers).get_json()["data"]["recommendations"]
        return next(item for item in recs if item["resource"]["id"] == res_id)

    def _find_catalog_item():
        items = client.get("/api/resources?domain=ev_charging").get_json()["data"]["resources"]
        return next(item for item in items if item["id"] == res_id)

    # 1. Initially all 4 charging ports are available
    rec0 = _find_rec_item(u2_h)
    cat0 = _find_catalog_item()
    assert rec0["resource"]["unit_summary"]["total_units"] == 4
    assert rec0["resource"]["unit_summary"]["available_units"] == 4
    assert rec0["resource"]["unit_summary"]["reserved_units"] == 0
    assert cat0["unit_summary"]["available_units"] == 4

    # 2. Driver 1 places a temporary hold on PORT-04 for an upcoming 60-min slot
    slot = (utcnow() + timedelta(hours=1)).replace(minute=0, second=0, microsecond=0)
    h4 = client.post(
        f"/api/resources/{res_id}/holds",
        headers=u1_h,
        json={"unit_id": port_by_code["PORT-04"], "slot_start": slot.isoformat(), "duration_minutes": 60},
    )
    assert h4.status_code == 201, h4.get_json()
    hold4_id = h4.get_json()["data"]["hold"]["id"]

    # Immediately reflected on Dashboard (/api/recommendations) and Catalog (/api/resources)
    rec1 = _find_rec_item(u2_h)
    cat1 = _find_catalog_item()
    assert rec1["resource"]["unit_summary"]["total_units"] == 4
    assert rec1["resource"]["unit_summary"]["available_units"] == 3
    assert rec1["resource"]["unit_summary"]["reserved_units"] == 1
    assert any("3 of 4 available (1 reserved)" in r for r in rec1["reasons"])
    assert cat1["unit_summary"]["total_units"] == 4
    assert cat1["unit_summary"]["available_units"] == 3
    assert cat1["unit_summary"]["reserved_units"] == 1

    # Resource details for overlapping window shows 3 available, PORT-04 reserved
    det1 = client.get(
        f"/api/resources/{res_id}",
        query_string={"slot_start": (slot + timedelta(minutes=30)).isoformat(), "duration_minutes": 60},
    ).get_json()["data"]["resource"]
    assert det1["unit_summary"]["total_units"] == 4
    assert det1["unit_summary"]["available_units"] == 3
    assert det1["unit_summary"]["reserved_units"] == 1
    p4_detail = next(u for u in det1["units"] if u["unit_code"] == "PORT-04")
    assert p4_detail["availability_status"] == "reserved"

    # 3. Overlapping hold on PORT-04 rejected
    overlap = client.post(
        f"/api/resources/{res_id}/holds",
        headers=u2_h,
        json={"unit_id": port_by_code["PORT-04"], "slot_start": (slot + timedelta(minutes=30)).isoformat(), "duration_minutes": 60},
    )
    assert overlap.status_code == 409

    # Confirm PORT-04; still before slot_end -> must remain 3 available, 1 reserved (never released early)
    c4 = client.post(
        f"/api/reservations/holds/{hold4_id}/confirm",
        headers={**u1_h, "Idempotency-Key": "sync-ev-confirm-4"},
    )
    assert c4.status_code == 200
    res4_id = c4.get_json()["data"]["reservation"]["id"]

    rec2 = _find_rec_item(u2_h)
    assert rec2["resource"]["unit_summary"]["total_units"] == 4
    assert rec2["resource"]["unit_summary"]["available_units"] == 3
    assert rec2["resource"]["unit_summary"]["reserved_units"] == 1

    # 4. Once reservation reaches its end time (slot_end <= now), port automatically restores to AVAILABLE (3 -> 4)
    with app.app_context():
        alloc = db.session.query(ResourceAllocation).filter_by(unit_id=port_by_code["PORT-04"], status="confirmed").first()
        assert alloc is not None
        alloc.slot_start = utcnow() - timedelta(minutes=65)
        alloc.slot_end = utcnow() - timedelta(seconds=5)
        db.session.commit()

    rec3 = _find_rec_item(u2_h)
    assert rec3["resource"]["unit_summary"]["total_units"] == 4
    assert rec3["resource"]["unit_summary"]["available_units"] == 4
    assert rec3["resource"]["unit_summary"]["reserved_units"] == 0

    # 5. Expiration restores availability from 3 -> 4
    slot_exp = (utcnow() + timedelta(hours=3)).replace(minute=0, second=0, microsecond=0)
    h2 = client.post(
        f"/api/resources/{res_id}/holds",
        headers=u2_h,
        json={"unit_id": port_by_code["PORT-02"], "slot_start": slot_exp.isoformat(), "duration_minutes": 60},
    )
    assert h2.status_code == 201
    hold2_id = h2.get_json()["data"]["hold"]["id"]
    assert _find_rec_item(u1_h)["resource"]["unit_summary"]["available_units"] == 3

    with app.app_context():
        hold_row = db.session.get(ResourceHold, hold2_id)
        hold_row.expires_at = utcnow() - timedelta(seconds=5)
        db.session.commit()

    rec4 = _find_rec_item(u1_h)
    assert rec4["resource"]["unit_summary"]["available_units"] == 4
    assert rec4["resource"]["unit_summary"]["reserved_units"] == 0

    # 6. Cancellation of confirmed booking restores availability from 3 -> 4
    h3 = client.post(
        f"/api/resources/{res_id}/holds",
        headers=u2_h,
        json={"unit_id": port_by_code["PORT-03"], "slot_start": slot_exp.isoformat(), "duration_minutes": 60},
    )
    hold3_id = h3.get_json()["data"]["hold"]["id"]
    c3 = client.post(
        f"/api/reservations/holds/{hold3_id}/confirm",
        headers={**u2_h, "Idempotency-Key": "sync-ev-confirm-3"},
    )
    assert c3.status_code == 200
    res3_id = c3.get_json()["data"]["reservation"]["id"]
    assert _find_rec_item(u1_h)["resource"]["unit_summary"]["available_units"] == 3
    assert _find_rec_item(u1_h)["resource"]["unit_summary"]["reserved_units"] == 1

    cancel3 = client.post(f"/api/reservations/{res3_id}/cancel", headers=u2_h)
    assert cancel3.status_code == 200
    rec5 = _find_rec_item(u1_h)
    assert rec5["resource"]["unit_summary"]["total_units"] == 4
    assert rec5["resource"]["unit_summary"]["available_units"] == 4
    assert rec5["resource"]["unit_summary"]["reserved_units"] == 0
    assert res4_id != res3_id


def test_provider_resource_deletion_safety_and_cascades(client, app, register_and_login):
    from app.extensions import db
    from app.models.reservation import ResourceHold

    _, prov_a_h = register_and_login("Del Prov A", "del-prov-a@example.com", role="provider")
    _, prov_b_h = register_and_login("Del Prov B", "del-prov-b@example.com", role="provider")
    _, cons_h = register_and_login("Del Consumer", "del-cons@example.com", role="consumer")

    # 1. Create resource, have consumer create expired + cancelled holds + waitlist (NO confirmed reservations)
    res1 = _create_provider_resource(
        client,
        prov_a_h,
        "ev_charging",
        "Deletable Charging Hub",
        {"station_name": "Deletable Hub", "connector_type": "CCS2", "power_capacity_kw": 120, "port_count": 2},
    )
    res1_id = res1["id"]
    slot = (utcnow() + timedelta(hours=2)).replace(minute=0, second=0, microsecond=0)

    # Active hold blocks deletion (409)
    h_act = client.post(
        f"/api/resources/{res1_id}/holds",
        headers=cons_h,
        json={"unit_id": res1["units"][0]["id"], "slot_start": slot.isoformat(), "duration_minutes": 60},
    )
    assert h_act.status_code == 201
    hold1_id = h_act.get_json()["data"]["hold"]["id"]
    assert client.delete(f"/api/resources/{res1_id}", headers=prov_a_h).status_code == 409

    # Cancel hold1 and create a second hold that expires, plus waitlist entry
    assert client.post(f"/api/reservations/holds/{hold1_id}/cancel", headers=cons_h).status_code == 200
    h_exp = client.post(
        f"/api/resources/{res1_id}/holds",
        headers=cons_h,
        json={"unit_id": res1["units"][1]["id"], "slot_start": slot.isoformat(), "duration_minutes": 60},
    )
    hold_exp_id = h_exp.get_json()["data"]["hold"]["id"]
    with app.app_context():
        h_row = db.session.get(ResourceHold, hold_exp_id)
        h_row.expires_at = utcnow() - timedelta(seconds=5)
        db.session.commit()

    # Authorization checks before deletion
    assert client.delete(f"/api/resources/{res1_id}").status_code == 401
    assert client.delete(f"/api/resources/{res1_id}", headers=cons_h).status_code == 403
    assert client.delete(f"/api/resources/{res1_id}", headers=prov_b_h).status_code == 403
    assert client.delete("/api/resources/not-a-uuid", headers=prov_a_h).status_code == 400
    assert (
        client.delete("/api/resources/00000000-0000-0000-0000-000000000999", headers=prov_a_h).status_code == 404
    )

    # Eligible deletion succeeds cleanly even though expired & cancelled holds existed!
    del_ok = client.delete(f"/api/resources/{res1_id}", headers=prov_a_h)
    assert del_ok.status_code == 200
    assert client.get(f"/api/resources/{res1_id}").status_code == 404
    dash_after = client.get("/api/provider/dashboard", headers=prov_a_h).get_json()["data"]
    assert all(r["id"] != res1_id for r in dash_after["resources"])

    # 2. Resource with confirmed reservation (even after cancellation) blocks deletion to preserve history
    ev_res = _create_provider_resource(
        client,
        prov_a_h,
        "event_booking",
        "Protected Gala",
        {"event_date": (utcnow() + timedelta(days=4)).isoformat(), "venue": "Hall B", "capacity": 25},
    )
    ev_id = ev_res["id"]
    eh = client.post(
        f"/api/resources/{ev_id}/holds",
        headers=cons_h,
        json={"quantity": 2, "seat_labels": ["A1", "A2"]},
    ).get_json()["data"]["hold"]
    ec = client.post(
        f"/api/reservations/holds/{eh['id']}/confirm",
        headers={**cons_h, "Idempotency-Key": "del-protect-1"},
    )
    assert ec.status_code == 200
    blocked_del = client.delete(f"/api/resources/{ev_id}", headers=prov_a_h)
    assert blocked_del.status_code == 409
    assert blocked_del.get_json()["code"] == "RESOURCE_HAS_CONFIRMED_RESERVATIONS"

    # Resource and reservation history remain completely intact
    assert client.get(f"/api/resources/{ev_id}").status_code == 200
    assert len(client.get("/api/reservations/my", headers=cons_h).get_json()["data"]["reservations"]) == 1


def test_event_real_time_seat_availability_sync_two_consumers_and_concurrency(client, app, register_and_login):
    from concurrent.futures import ThreadPoolExecutor
    from app.extensions import db
    from app.models.reservation import ResourceHold

    _, prov_h = register_and_login("Event Sync Prov", "ev-sync-prov@example.com", role="provider")
    _, c1_h = register_and_login("Consumer Alpha", "alpha-ev@example.com", role="consumer")
    _, c2_h = register_and_login("Consumer Beta", "beta-ev@example.com", role="consumer")

    # Create event with custom non-150 capacity (30) to confirm no hardcoded totals
    created = _create_provider_resource(
        client,
        prov_h,
        "event_booking",
        "Distributed Architecture Forum",
        {"event_date": (utcnow() + timedelta(days=6)).isoformat(), "venue": "Auditorium 3", "capacity": 30},
    )
    res_id = created["id"]
    legacy_event_id = created["legacy_event_id"]

    # 1. Both consumers see identical initial counts (30 available, 0 held, 0 booked)
    m0 = client.get(f"/api/events/{legacy_event_id}/seat-map").get_json()["data"]["seat_map"]
    assert m0["summary"]["total_seats"] == 30
    assert m0["summary"]["available_seats"] == 30
    assert m0["summary"]["held_seats"] == 0
    assert m0["summary"]["booked_seats"] == 0

    # 2. Consumer A holds 2 specific seats A1 & A2
    h1 = client.post(
        f"/api/resources/{res_id}/holds",
        headers=c1_h,
        json={"quantity": 2, "seat_labels": ["A1", "A2"]},
    )
    assert h1.status_code == 201
    hold1_id = h1.get_json()["data"]["hold"]["id"]

    # Consumer B immediately sees A1 & A2 as HELD and counts updated (28 available, 2 held, 0 booked)
    m1 = client.get(f"/api/events/{legacy_event_id}/seat-map").get_json()["data"]["seat_map"]
    s1 = m1["summary"]
    assert s1["total_seats"] == 30
    assert s1["available_seats"] == 28
    assert s1["held_seats"] == 2
    assert s1["booked_seats"] == 0
    assert s1["available_seats"] + s1["held_seats"] + s1["booked_seats"] == s1["total_seats"]
    states1 = {seat["label"]: seat["state"] for seat in m1["seats"]}
    assert states1["A1"] == "held"
    assert states1["A2"] == "held"

    # Consumer B cannot hold already-held seat A2
    conflict_b = client.post(
        f"/api/resources/{res_id}/holds",
        headers=c2_h,
        json={"quantity": 1, "seat_labels": ["A2"]},
    )
    assert conflict_b.status_code == 409

    # 3. Concurrent race on exact same seats B1, B2 -> strictly 1 succeeds, others rejected
    extra_users = [
        register_and_login(f"Racer {i}", f"racer-{i}@example.com", role="consumer")[1]
        for i in range(6)
    ]

    def _race_hold(hdr):
        with app.test_client() as tc:
            return tc.post(
                f"/api/resources/{res_id}/holds",
                headers=hdr,
                json={"quantity": 2, "seat_labels": ["B1", "B2"]},
            ).status_code

    with ThreadPoolExecutor(max_workers=6) as pool:
        race_codes = list(pool.map(_race_hold, extra_users))

    assert race_codes.count(201) == 1
    assert race_codes.count(409) == 5

    # Confirm hold1 -> A1, A2 become BOOKED (total=30, avail=26, held=2, booked=2)
    c_ok = client.post(
        f"/api/reservations/holds/{hold1_id}/confirm",
        headers={**c1_h, "Idempotency-Key": "ev-sync-conf-1"},
    )
    assert c_ok.status_code == 200
    r1_id = c_ok.get_json()["data"]["reservation"]["id"]

    m2 = client.get(f"/api/events/{legacy_event_id}/seat-map").get_json()["data"]["seat_map"]
    s2 = m2["summary"]
    assert s2["total_seats"] == 30
    assert s2["available_seats"] == 26
    assert s2["held_seats"] == 2
    assert s2["booked_seats"] == 2
    assert s2["available_seats"] + s2["held_seats"] + s2["booked_seats"] == 30
    states2 = {seat["label"]: seat["state"] for seat in m2["seats"]}
    assert states2["A1"] == "booked"
    assert states2["A2"] == "booked"
    assert states2["B1"] == "held"

    # 4. Expire B1, B2 hold -> get_event_seat_map sweeps expired ResourceHold & frees B1, B2!
    with app.app_context():
        b_hold = (
            db.session.query(ResourceHold)
            .filter(ResourceHold.resource_id == res_id, ResourceHold.status == "active")
            .first()
        )
        assert b_hold is not None
        b_hold.expires_at = utcnow() - timedelta(seconds=5)
        db.session.commit()

    m3 = client.get(f"/api/events/{legacy_event_id}/seat-map").get_json()["data"]["seat_map"]
    s3 = m3["summary"]
    assert s3["available_seats"] == 28
    assert s3["held_seats"] == 0
    assert s3["booked_seats"] == 2
    states3 = {seat["label"]: seat["state"] for seat in m3["seats"]}
    assert states3["B1"] == "available"
    assert states3["B2"] == "available"

    # 5. Waitlist still works when full/requested, and cancelling booking restores A1, A2 to available
    assert client.post(f"/api/reservations/{r1_id}/cancel", headers=c1_h).status_code == 200
    m4 = client.get(f"/api/events/{legacy_event_id}/seat-map").get_json()["data"]["seat_map"]
    assert m4["summary"]["available_seats"] == 30
    assert m4["summary"]["held_seats"] == 0
    assert m4["summary"]["booked_seats"] == 0
    wl = client.post(f"/api/resources/{res_id}/waitlist", headers=c2_h, json={"requested_quantity": 2})
    assert wl.status_code == 201


def test_targeted_techfest_event_deletion_preserves_summit_and_enforces_booking_restrictions(
    client, register_and_login
):
    _, prov_a_h = register_and_login("TechFest Owner", "owner-tf@example.com", role="provider")
    _, prov_b_h = register_and_login("Summit Owner", "owner-sum@example.com", role="provider")
    _, cons_h = register_and_login("Summit Guest", "guest-sum@example.com", role="consumer")

    techfest = _create_provider_resource(
        client,
        prov_a_h,
        "event_booking",
        "TechFest 2026",
        {"event_date": (utcnow() + timedelta(days=5)).isoformat(), "venue": "Hall A", "capacity": 100},
    )
    summit = _create_provider_resource(
        client,
        prov_b_h,
        "event_booking",
        "Tech Innovation Summit 2026",
        {"event_date": (utcnow() + timedelta(days=7)).isoformat(), "venue": "Hall B", "capacity": 150},
    )

    # Confirm reservations on Tech Innovation Summit 2026
    sum_hold = client.post(
        f"/api/resources/{summit['id']}/holds",
        headers=cons_h,
        json={"quantity": 2, "seat_labels": ["A1", "A2"]},
    ).get_json()["data"]["hold"]
    sum_conf = client.post(
        f"/api/reservations/holds/{sum_hold['id']}/confirm",
        headers={**cons_h, "Idempotency-Key": "summit-keep-1"},
    )
    assert sum_conf.status_code == 200

    # Other provider cannot delete TechFest 2026
    assert client.delete(f"/api/resources/{techfest['id']}", headers=prov_b_h).status_code == 403

    # Owner deletes eligible TechFest 2026 by exact ID -> only TechFest 2026 removed
    del_ok = client.delete(f"/api/resources/{techfest['id']}", headers=prov_a_h)
    assert del_ok.status_code == 200
    assert client.get(f"/api/resources/{techfest['id']}").status_code == 404

    # Tech Innovation Summit 2026 and its confirmed booking remain intact
    summit_after = client.get(f"/api/resources/{summit['id']}")
    assert summit_after.status_code == 200
    assert summit_after.get_json()["data"]["resource"]["availability"]["remaining_capacity"] == 148
    assert (
        client.get("/api/provider/dashboard", headers=prov_b_h).get_json()["data"]["summary"]["confirmed_reservations"]
        == 1
    )

    # Legacy confirmed booking on an event blocks resource deletion and explains why
    leg_ev = client.post(
        "/api/events",
        headers=prov_b_h,
        json={
            "name": "Booked Legacy Fest",
            "description": "Protected legacy event",
            "location": "Hyderabad",
            "event_date": (utcnow() + timedelta(days=4)).isoformat(),
            "capacity": 50,
        },
    ).get_json()["data"]["event"]
    lh = client.post(
        f"/api/events/{leg_ev['id']}/holds", headers=cons_h, json={"quantity": 2}
    ).get_json()["data"]["hold"]
    client.post(f"/api/holds/{lh['id']}/confirm", headers={**cons_h, "Idempotency-Key": "leg-protect-1"})

    matched = next(
        r
        for r in client.get("/api/provider/resources", headers=prov_b_h).get_json()["data"]["resources"]
        if r["legacy_event_id"] == leg_ev["id"]
    )
    blocked = client.delete(f"/api/resources/{matched['id']}", headers=prov_b_h)
    assert blocked.status_code == 409
    assert "confirmed booking" in blocked.get_json()["message"].lower()
    assert client.get("/api/provider/dashboard", headers=prov_b_h).get_json()["data"]["summary"]["confirmed_reservations"] == 2


def test_unlabeled_legacy_bookings_and_newly_booked_seats_mark_all_100_booked(app, client, register_and_login):
    from app.extensions import db
    from app.models.booking import Booking
    from app.models.domain import Resource, ResourceAvailability
    from app.models.event import Event
    from app.models.hold import Hold

    _, org_h = register_and_login("TF Host", "tf-host-100@example.com", role="provider")
    cons1, c1_h = register_and_login("Buyer 98", "buyer98@example.com", role="consumer")
    _, c2_h = register_and_login("Buyer 2", "buyer2@example.com", role="consumer")

    ev = client.post(
        "/api/events",
        headers=org_h,
        json={
            "name": "TechFest 2026 Color Sync",
            "description": "100 capacity event",
            "location": "Hyderabad",
            "event_date": (utcnow() + timedelta(days=5)).isoformat(),
            "capacity": 100,
        },
    ).get_json()["data"]["event"]
    ev_id = ev["id"]

    # Simulate 98 seats booked in an earlier session WITHOUT explicit seat_labels
    with app.app_context():
        ev_row = db.session.get(Event, ev_id)
        h_old = Hold(
            user_id=cons1["id"],
            event_id=ev_row.id,
            quantity=98,
            seat_labels=None,
            status="confirmed",
            expires_at=utcnow() + timedelta(minutes=2),
        )
        db.session.add(h_old)
        db.session.flush()
        b_old = Booking(
            user_id=cons1["id"],
            event_id=ev_row.id,
            hold_id=h_old.id,
            quantity=98,
            seat_labels=None,
            idempotency_key="old-98-unlabeled",
            status="confirmed",
        )
        db.session.add(b_old)
        ev_row.remaining_seats = 2
        res_row = db.session.query(Resource).filter_by(legacy_event_id=ev_row.id).first()
        avail_row = db.session.get(ResourceAvailability, res_row.id)
        avail_row.remaining_capacity = 2
        db.session.commit()
        res_id = str(res_row.id)

    # Seat map must show ALL 98 previously booked seats as 'booked' and only 2 as 'available'
    smap1 = client.get(f"/api/events/{ev_id}/seat-map").get_json()["data"]["seat_map"]
    assert smap1["summary"]["total_seats"] == 100
    assert smap1["summary"]["booked_seats"] == 98
    assert smap1["summary"]["available_seats"] == 2
    assert sum(1 for s in smap1["seats"] if s["state"] == "booked") == 98
    free_labels = [s["label"] for s in smap1["seats"] if s["state"] == "available"]
    assert len(free_labels) == 2

    # Second consumer holds and confirms the remaining 2 seats
    h2 = client.post(
        f"/api/resources/{res_id}/holds",
        headers=c2_h,
        json={"quantity": 2, "seat_labels": free_labels},
    )
    assert h2.status_code == 201
    hold2_id = h2.get_json()["data"]["hold"]["id"]
    c2 = client.post(
        f"/api/reservations/holds/{hold2_id}/confirm",
        headers={**c2_h, "Idempotency-Key": "confirm-final-2"},
    )
    assert c2.status_code == 200

    # All 100 seats must now show as BOOKED and 0 AVAILABLE
    smap2 = client.get(f"/api/events/{ev_id}/seat-map").get_json()["data"]["seat_map"]
    assert smap2["summary"]["total_seats"] == 100
    assert smap2["summary"]["booked_seats"] == 100
    assert smap2["summary"]["available_seats"] == 0
    assert smap2["summary"]["held_seats"] == 0
    assert sum(1 for s in smap2["seats"] if s["state"] == "booked") == 100
    assert sum(1 for s in smap2["seats"] if s["state"] == "available") == 0
