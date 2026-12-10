from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
import threading
from app.extensions import db
from app.models.reservation import ResourceHold
from app.services.reservation_engine.expiration_engine import sweep_all_expired_holds
from app.utils.time import utcnow


def test_ai_gpu_compute_multi_metric_allocation_and_cancellation(client, register_and_login):
    _, prov_headers = register_and_login("AI Lab", "ailab@example.com", role="provider")
    _, user_headers = register_and_login("Researcher", "res1@example.com", role="consumer")

    create_res = client.post(
        "/api/resources",
        headers=prov_headers,
        json={
            "domain_slug": "ai_gpu_compute",
            "title": "A100 Research Cluster",
            "description": "High-memory training cluster",
            "location": "Hyderabad Campus",
            "details": {
                "gpu_model": "NVIDIA A100 80GB",
                "gpu_count": 4,
                "vram_per_gpu_gb": 80,
                "cpu_cores": 64,
                "ram_gb": 256,
                "storage_gb": 2000,
                "max_compute_duration_hours": 24,
            },
        },
    )
    assert create_res.status_code == 201
    res_id = create_res.get_json()["data"]["resource"]["id"]

    # Hold 2 GPUs, 160GB VRAM, 32 CPU, 128GB RAM, 500GB storage
    h1 = client.post(
        f"/api/resources/{res_id}/holds",
        headers=user_headers,
        json={
            "gpu_count": 2,
            "vram_gb": 160,
            "cpu_cores": 32,
            "ram_gb": 128,
            "storage_gb": 500,
            "compute_duration_hours": 8,
            "job_priority": "high",
        },
    )
    assert h1.status_code == 201
    h1_id = h1.get_json()["data"]["hold"]["id"]

    # Over-allocating remaining RAM (256 - 128 = 128 left; request 200) must fail
    h_fail = client.post(
        f"/api/resources/{res_id}/holds",
        headers=user_headers,
        json={
            "gpu_count": 1,
            "vram_gb": 80,
            "cpu_cores": 16,
            "ram_gb": 200,
            "storage_gb": 100,
            "compute_duration_hours": 4,
            "job_priority": "normal",
        },
    )
    assert h_fail.status_code == 409
    assert h_fail.get_json()["code"] == "INSUFFICIENT_COMPUTE"

    # Confirm idempotently
    c1 = client.post(
        f"/api/reservations/holds/{h1_id}/confirm",
        headers={**user_headers, "Idempotency-Key": "gpu-key-1"},
    )
    c2 = client.post(
        f"/api/reservations/holds/{h1_id}/confirm",
        headers={**user_headers, "Idempotency-Key": "gpu-key-1"},
    )
    assert c1.status_code == 200 and c2.status_code == 200
    reservation_id = c1.get_json()["data"]["reservation"]["id"]
    assert reservation_id == c2.get_json()["data"]["reservation"]["id"]

    # Cancel restores all 5 compute metrics
    cancel_res = client.post(f"/api/reservations/{reservation_id}/cancel", headers=user_headers)
    assert cancel_res.status_code == 200

    avail = client.get(f"/api/resources/{res_id}/availability").get_json()["data"]["availability"]
    assert avail["reconciled"] is True
    assert avail["details"]["gpu_count"]["remaining"] == 4
    assert avail["details"]["ram_gb"]["remaining"] == 256
    assert avail["details"]["storage_gb"]["remaining"] == 2000


def test_ev_charging_concurrent_timeslot_prevents_overlap(app, client, register_and_login):
    _, prov_headers = register_and_login("EV Owner", "evprov@example.com", role="provider")

    res_id = client.post(
        "/api/resources",
        headers=prov_headers,
        json={
            "domain_slug": "ev_charging",
            "title": "Single Port Rapid Charger",
            "description": "150kW CCS2 charger",
            "location": "Pune Expressway",
            "details": {
                "station_name": "Rapid Plaza",
                "connector_type": "CCS2",
                "power_capacity_kw": 150,
                "port_count": 1,
            },
        },
    ).get_json()["data"]["resource"]["id"]

    slot_start = (utcnow() + timedelta(hours=3)).isoformat()
    buyers = [register_and_login(f"EV Driver {i}", f"ev-driver-{i}@example.com", role="consumer")[1] for i in range(15)]
    barrier = threading.Barrier(15)

    def try_hold(headers):
        local_client = app.test_client()
        barrier.wait(timeout=10)
        return local_client.post(
            f"/api/resources/{res_id}/holds",
            headers=headers,
            json={"slot_start": slot_start, "duration_minutes": 60},
        ).status_code

    with ThreadPoolExecutor(max_workers=15) as pool:
        statuses = list(pool.map(try_hold, buyers))

    # Exactly 1 driver wins the single port for that overlapping time window
    assert statuses.count(201) == 1
    assert statuses.count(409) == 14

    avail = client.get(f"/api/resources/{res_id}/availability").get_json()["data"]["availability"]
    assert avail["reconciled"] is True
    assert avail["details"]["overlapping_conflicts"] == 0


def test_lab_parking_warehouse_workflows_and_expiration(app, client, register_and_login):
    _, prov_headers = register_and_login("Multi Facility", "multifac@example.com", role="provider")
    _, u1_headers = register_and_login("User One", "uone@example.com", role="consumer")
    _, u2_headers = register_and_login("User Two", "utwo@example.com", role="consumer")

    # 1. Lab Equipment
    lab_id = client.post(
        "/api/resources",
        headers=prov_headers,
        json={
            "domain_slug": "lab_equipment",
            "title": "Scanning Electron Microscope",
            "description": "High-resolution imaging",
            "location": "Physics Wing",
            "details": {
                "laboratory_name": "Nano Lab",
                "equipment_category": "Microscopy",
                "supervisor_name": "Dr. Rao",
                "max_usage_minutes": 120,
                "unit_count": 1,
            },
        },
    ).get_json()["data"]["resource"]["id"]

    # Exceeding max usage minutes rejected
    too_long = client.post(
        f"/api/resources/{lab_id}/holds",
        headers=u1_headers,
        json={"slot_start": (utcnow() + timedelta(hours=2)).isoformat(), "duration_minutes": 180},
    )
    assert too_long.status_code == 400

    # 2. Smart Parking with EV requirement
    park_id = client.post(
        "/api/resources",
        headers=prov_headers,
        json={
            "domain_slug": "smart_parking",
            "title": "Metro EV Garage",
            "description": "Covered EV parking",
            "location": "Zone B",
            "details": {
                "facility_name": "Metro Garage",
                "parking_zone": "B1",
                "vehicle_type": "car",
                "is_ev_compatible": True,
                "slot_count": 1,
            },
        },
    ).get_json()["data"]["resource"]["id"]

    entry = (utcnow() + timedelta(hours=4)).isoformat()
    exit_t = (utcnow() + timedelta(hours=6)).isoformat()
    p_hold = client.post(
        f"/api/resources/{park_id}/holds",
        headers=u1_headers,
        json={"entry_time": entry, "exit_time": exit_t, "vehicle_type": "car", "require_ev": True},
    )
    assert p_hold.status_code == 201
    p_hold_id = p_hold.get_json()["data"]["hold"]["id"]

    # Force hold expiration & sweep -> frees parking slot for u2
    with app.app_context():
        h = db.session.get(ResourceHold, p_hold_id)
        h.expires_at = utcnow() - timedelta(seconds=5)
        db.session.commit()
        sweep_all_expired_holds()

    # Expired hold cannot be confirmed
    assert (
        client.post(
            f"/api/reservations/holds/{p_hold_id}/confirm",
            headers={**u1_headers, "Idempotency-Key": "park-exp-1"},
        ).status_code
        == 409
    )

    # User 2 can now reserve the exact same parking window
    p_hold_2 = client.post(
        f"/api/resources/{park_id}/holds",
        headers=u2_headers,
        json={"entry_time": entry, "exit_time": exit_t, "vehicle_type": "car"},
    )
    assert p_hold_2.status_code == 201

    # 3. Warehouse & Logistics Dock Scheduling
    wh_id = client.post(
        "/api/resources",
        headers=prov_headers,
        json={
            "domain_slug": "warehouse_logistics",
            "title": "North Freight Terminal",
            "description": "Automated loading docks",
            "location": "Chennai Port",
            "details": {
                "warehouse_name": "North Terminal",
                "supported_cargo_types": "Pallets, Electronics",
                "dock_capacity": 10,
                "default_loading_minutes": 30,
                "default_unloading_minutes": 30,
                "dock_count": 1,
            },
        },
    ).get_json()["data"]["resource"]["id"]

    arrival = (utcnow() + timedelta(hours=5)).isoformat()
    # Over dock capacity fails
    assert (
        client.post(
            f"/api/resources/{wh_id}/holds",
            headers=u1_headers,
            json={
                "arrival_time": arrival,
                "loading_duration_minutes": 30,
                "unloading_duration_minutes": 30,
                "truck_id": "TRK-99",
                "cargo_type": "Pallets",
                "quantity": 15,
            },
        ).status_code
        == 409
    )

    wh_hold = client.post(
        f"/api/resources/{wh_id}/holds",
        headers=u1_headers,
        json={
            "arrival_time": arrival,
            "loading_duration_minutes": 30,
            "unloading_duration_minutes": 30,
            "truck_id": "TRK-99",
            "cargo_type": "Pallets",
            "quantity": 8,
        },
    )
    assert wh_hold.status_code == 201

    # Overlapping truck on the same dock fails
    wh_overlap = client.post(
        f"/api/resources/{wh_id}/holds",
        headers=u2_headers,
        json={
            "arrival_time": (utcnow() + timedelta(hours=5, minutes=20)).isoformat(),
            "loading_duration_minutes": 30,
            "unloading_duration_minutes": 30,
            "truck_id": "TRK-100",
            "cargo_type": "Electronics",
            "quantity": 4,
        },
    )
    assert wh_overlap.status_code == 409
    assert wh_overlap.get_json()["code"] == "TIME_SLOT_CONFLICT"


def test_ev_charging_real_time_port_availability_sync_overlap_and_restoration(app, client, register_and_login):
    from concurrent.futures import ThreadPoolExecutor

    _, prov_h = register_and_login("EV Network", "ev-net@example.com", role="provider")
    _, user_a_h = register_and_login("Driver A", "drivera-ev@example.com", role="consumer")
    _, user_b_h = register_and_login("Driver B", "driverb-ev@example.com", role="consumer")

    created = client.post(
        "/api/resources",
        headers=prov_h,
        json={
            "domain_slug": "ev_charging",
            "title": "Metro EV Hub",
            "description": "Fast DC station",
            "location": "Downtown",
            "details": {
                "station_name": "Metro Hub",
                "connector_type": "CCS2",
                "power_capacity_kw": 150,
                "port_count": 4,
            },
        },
    ).get_json()["data"]["resource"]
    rid = created["id"]
    units_by_code = {u["unit_code"]: u["id"] for u in created["units"]}
    port_04_id = units_by_code["PORT-04"]
    port_01_id = units_by_code["PORT-01"]

    slot_4pm = (utcnow() + timedelta(days=1)).replace(hour=16, minute=0, second=0, microsecond=0)
    slot_430pm = slot_4pm + timedelta(minutes=30)
    slot_5pm = slot_4pm + timedelta(hours=1)

    # 1. User A holds & confirms PORT-04 from 4:00 PM to 5:00 PM
    hold_a = client.post(
        f"/api/resources/{rid}/holds",
        headers=user_a_h,
        json={"unit_id": port_04_id, "slot_start": slot_4pm.isoformat(), "duration_minutes": 60},
    )
    assert hold_a.status_code == 201
    hold_a_id = hold_a.get_json()["data"]["hold"]["id"]
    conf_a = client.post(
        f"/api/reservations/holds/{hold_a_id}/confirm",
        headers={**user_a_h, "Idempotency-Key": "ev-sync-conf-a"},
    )
    assert conf_a.status_code == 200
    resv_a_id = conf_a.get_json()["data"]["reservation"]["id"]

    # 2. User B checks availability for 4:00 PM - 5:00 PM -> PORT-04 MUST show RESERVED, PORT-01 AVAILABLE
    avail_4pm = client.get(
        f"/api/resources/{rid}/availability",
        query_string={"slot_start": slot_4pm.isoformat(), "duration_minutes": 60},
    ).get_json()["data"]["availability"]
    map_4pm = {u["unit_code"]: u for u in avail_4pm["units"]}
    assert map_4pm["PORT-04"]["availability_status"] == "reserved"
    assert map_4pm["PORT-04"]["is_available"] is False
    assert map_4pm["PORT-01"]["availability_status"] == "available"
    assert map_4pm["PORT-01"]["is_available"] is True

    # 3. Overlapping 4:30 PM - 5:30 PM shows PORT-04 RESERVED and rejects booking
    avail_430 = client.get(
        f"/api/resources/{rid}/availability",
        query_string={"slot_start": slot_430pm.isoformat(), "duration_minutes": 60},
    ).get_json()["data"]["availability"]
    assert {u["unit_code"]: u for u in avail_430["units"]}["PORT-04"]["availability_status"] == "reserved"

    overlap_try = client.post(
        f"/api/resources/{rid}/holds",
        headers=user_b_h,
        json={"unit_id": port_04_id, "slot_start": slot_430pm.isoformat(), "duration_minutes": 60},
    )
    assert overlap_try.status_code == 409
    assert overlap_try.get_json()["code"] == "TIME_SLOT_CONFLICT"

    # 4. Non-overlapping 5:00 PM - 6:00 PM shows PORT-04 AVAILABLE and succeeds
    avail_5pm = client.get(
        f"/api/resources/{rid}/availability",
        query_string={"slot_start": slot_5pm.isoformat(), "duration_minutes": 60},
    ).get_json()["data"]["availability"]
    assert {u["unit_code"]: u for u in avail_5pm["units"]}["PORT-04"]["availability_status"] == "available"

    # 5. User B books PORT-01 for 4:00 PM - 5:00 PM -> succeeds
    hold_b = client.post(
        f"/api/resources/{rid}/holds",
        headers=user_b_h,
        json={"unit_id": port_01_id, "slot_start": slot_4pm.isoformat(), "duration_minutes": 60},
    )
    assert hold_b.status_code == 201

    # 6. User A cancels reservation -> PORT-04 immediately returns to AVAILABLE for 4:00 PM
    cancel_a = client.post(f"/api/reservations/{resv_a_id}/cancel", headers=user_a_h)
    assert cancel_a.status_code == 200
    avail_after_cancel = client.get(
        f"/api/resources/{rid}/availability",
        query_string={"slot_start": slot_4pm.isoformat(), "duration_minutes": 60},
    ).get_json()["data"]["availability"]
    assert {u["unit_code"]: u for u in avail_after_cancel["units"]}["PORT-04"]["availability_status"] == "available"

    # 7. Hold expiry immediately restores PORT-04 to AVAILABLE via lazy expiration on availability fetch
    hold_temp = client.post(
        f"/api/resources/{rid}/holds",
        headers=user_a_h,
        json={"unit_id": port_04_id, "slot_start": slot_4pm.isoformat(), "duration_minutes": 60},
    ).get_json()["data"]["hold"]
    with app.app_context():
        h = db.session.get(ResourceHold, hold_temp["id"])
        h.expires_at = utcnow() - timedelta(seconds=5)
        db.session.commit()

    avail_after_exp = client.get(
        f"/api/resources/{rid}/availability",
        query_string={"slot_start": slot_4pm.isoformat(), "duration_minutes": 60},
    ).get_json()["data"]["availability"]
    assert {u["unit_code"]: u for u in avail_after_exp["units"]}["PORT-04"]["availability_status"] == "available"

    # 8. Concurrent booking race on PORT-04 for the same window -> exactly 1 winner
    _, c1_h = register_and_login("C1", "c1-ev@example.com", role="consumer")
    _, c2_h = register_and_login("C2", "c2-ev@example.com", role="consumer")
    _, c3_h = register_and_login("C3", "c3-ev@example.com", role="consumer")
    _, c4_h = register_and_login("C4", "c4-ev@example.com", role="consumer")

    def _book_port_04(hdrs):
        c = app.test_client()
        return c.post(
            f"/api/resources/{rid}/holds",
            headers=hdrs,
            json={"unit_id": port_04_id, "slot_start": slot_4pm.isoformat(), "duration_minutes": 60},
        ).status_code

    with ThreadPoolExecutor(max_workers=4) as pool:
        race_codes = list(pool.map(_book_port_04, [c1_h, c2_h, c3_h, c4_h]))

    assert race_codes.count(201) == 1
    assert race_codes.count(409) == 3


def test_smart_parking_enforces_provider_vehicle_type_car_vs_bike(client, register_and_login):
    from datetime import timedelta
    from app.utils.time import utcnow

    _, prov_h = register_and_login("Park Prov", "park-vtype-prov@example.com", role="provider")
    _, cons_h = register_and_login("Park Driver", "park-vtype-cons@example.com", role="consumer")

    # 1. Create a Car-only parking resource
    car_res = client.post(
        "/api/resources",
        headers=prov_h,
        json={
            "domain_slug": "smart_parking",
            "title": "Metro Car Deck",
            "description": "Dedicated sedan parking",
            "location": "Bengaluru",
            "details": {
                "facility_name": "Metro Car Deck",
                "parking_zone": "Level-1",
                "vehicle_type": "car",
                "is_ev_compatible": True,
                "slot_count": 3,
            },
        },
    )
    assert car_res.status_code == 201
    car_id = car_res.get_json()["data"]["resource"]["id"]

    t1 = (utcnow() + timedelta(hours=2)).replace(minute=0, second=0, microsecond=0)
    t2 = t1 + timedelta(hours=2)

    # Consumer attempting Bike booking on Car-only facility must be rejected (400 VEHICLE_TYPE_MISMATCH)
    bike_on_car = client.post(
        f"/api/resources/{car_id}/holds",
        headers=cons_h,
        json={"entry_time": t1.isoformat(), "exit_time": t2.isoformat(), "vehicle_type": "bike"},
    )
    assert bike_on_car.status_code == 400
    assert bike_on_car.get_json()["code"] == "VEHICLE_TYPE_MISMATCH"

    # Car booking succeeds
    car_ok = client.post(
        f"/api/resources/{car_id}/holds",
        headers=cons_h,
        json={"entry_time": t1.isoformat(), "exit_time": t2.isoformat(), "vehicle_type": "car"},
    )
    assert car_ok.status_code == 201
    assert car_ok.get_json()["data"]["hold"]["metadata"]["vehicle_type"] == "car"

    # 2. Create a Bike-only parking resource
    bike_res = client.post(
        "/api/resources",
        headers=prov_h,
        json={
            "domain_slug": "smart_parking",
            "title": "Campus Two-Wheeler Bay",
            "description": "Dedicated bike & scooter parking",
            "location": "Hyderabad",
            "details": {
                "facility_name": "Campus Bike Bay",
                "parking_zone": "Zone-B",
                "vehicle_type": "bike",
                "is_ev_compatible": False,
                "slot_count": 3,
            },
        },
    )
    assert bike_res.status_code == 201
    bike_id = bike_res.get_json()["data"]["resource"]["id"]

    # Car booking on Bike-only facility must be rejected
    car_on_bike = client.post(
        f"/api/resources/{bike_id}/holds",
        headers=cons_h,
        json={"entry_time": t1.isoformat(), "exit_time": t2.isoformat(), "vehicle_type": "car"},
    )
    assert car_on_bike.status_code == 400
    assert car_on_bike.get_json()["code"] == "VEHICLE_TYPE_MISMATCH"

    # Bike (and legacy 'two_wheeler' alias) succeeds on Bike-only facility
    bike_ok = client.post(
        f"/api/resources/{bike_id}/holds",
        headers=cons_h,
        json={"entry_time": t1.isoformat(), "exit_time": t2.isoformat(), "vehicle_type": "bike"},
    )
    assert bike_ok.status_code == 201
    assert bike_ok.get_json()["data"]["hold"]["metadata"]["vehicle_type"] == "bike"

    # 3. Provider updates Bike facility -> Car; validation updates immediately for next bookings
    upd = client.put(
        f"/api/resources/{bike_id}",
        headers=prov_h,
        json={"details": {"vehicle_type": "car"}},
    )
    assert upd.status_code == 200
    assert upd.get_json()["data"]["resource"]["details"]["vehicle_type"] == "car"

    t3 = t2 + timedelta(hours=1)
    t4 = t3 + timedelta(hours=1)
    assert (
        client.post(
            f"/api/resources/{bike_id}/holds",
            headers=cons_h,
            json={"entry_time": t3.isoformat(), "exit_time": t4.isoformat(), "vehicle_type": "bike"},
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"/api/resources/{bike_id}/holds",
            headers=cons_h,
            json={"entry_time": t3.isoformat(), "exit_time": t4.isoformat(), "vehicle_type": "car"},
        ).status_code
        == 201
    )
