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
        json={"entry_time": entry, "exit_time": exit_t, "vehicle_type": "ev", "require_ev": True},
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
