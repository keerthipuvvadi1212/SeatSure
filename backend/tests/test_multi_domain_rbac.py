def test_public_cannot_register_as_admin(client):
    res = client.post(
        "/api/auth/register",
        json={
            "full_name": "Fake Admin",
            "email": "fake-admin@example.com",
            "password": "Password123!",
            "role": "admin",
        },
    )
    assert res.status_code == 400


def test_admin_provider_governance_and_role_isolation(client, register_and_login, create_admin_headers):
    _, consumer_headers = register_and_login("Consumer C", "consumer-c@example.com", role="consumer")
    prov_a, prov_a_headers = register_and_login("Provider A", "prov-a@example.com", role="provider")
    _, prov_b_headers = register_and_login("Provider B", "prov-b@example.com", role="provider")
    _, admin_headers = create_admin_headers()

    # Non-admins blocked from admin endpoints
    assert client.get("/api/admin/overview", headers=consumer_headers).status_code == 403
    assert client.get("/api/admin/overview", headers=prov_a_headers).status_code == 403

    # Provider A creates an EV station resource
    res_create = client.post(
        "/api/resources",
        headers=prov_a_headers,
        json={
            "domain_slug": "ev_charging",
            "title": "Metro Fast Hub",
            "description": "DC fast charging",
            "location": "Bengaluru",
            "details": {
                "station_name": "Metro Fast Hub",
                "connector_type": "CCS2",
                "power_capacity_kw": 120,
                "port_count": 2,
            },
        },
    )
    assert res_create.status_code == 201
    resource_id = res_create.get_json()["data"]["resource"]["id"]

    # Provider B cannot modify or delete Provider A's resource
    assert (
        client.put(
            f"/api/resources/{resource_id}",
            headers=prov_b_headers,
            json={"title": "Hijacked Hub"},
        ).status_code
        == 403
    )
    assert client.delete(f"/api/resources/{resource_id}", headers=prov_b_headers).status_code == 403

    # Admin suspends Provider A -> Provider A cannot create new resources
    prov_id = prov_a["provider"]["id"]
    suspend_res = client.patch(
        f"/api/admin/providers/{prov_id}/status",
        headers=admin_headers,
        json={"status": "suspended"},
    )
    assert suspend_res.status_code == 200
    assert suspend_res.get_json()["data"]["provider"]["status"] == "suspended"

    blocked = client.post(
        "/api/resources",
        headers=prov_a_headers,
        json={
            "domain_slug": "smart_parking",
            "title": "Suspended Parking",
            "description": "Blocked",
            "location": "Delhi",
            "details": {"facility_name": "P1", "parking_zone": "Z1", "slot_count": 3},
        },
    )
    assert blocked.status_code == 403
    assert blocked.get_json()["code"] == "PROVIDER_SUSPENDED"

    # Admin re-approves Provider A -> allowed again
    reapprove = client.patch(
        f"/api/admin/providers/{prov_id}/status",
        headers=admin_headers,
        json={"status": "approved"},
    )
    assert reapprove.status_code == 200

    allowed_again = client.post(
        "/api/resources",
        headers=prov_a_headers,
        json={
            "domain_slug": "smart_parking",
            "title": "Restored Parking",
            "description": "Allowed",
            "location": "Delhi",
            "details": {"facility_name": "P1", "parking_zone": "Z1", "slot_count": 3},
        },
    )
    assert allowed_again.status_code == 201

    # Admin overview & reconciliation work
    recon = client.get("/api/admin/reconciliation", headers=admin_headers)
    assert recon.status_code == 200
    assert recon.get_json()["data"]["all_reconciled"] is True


def test_single_role_signup_and_strict_mode_boundaries(client, register_and_login):
    from datetime import timedelta
    from app.utils.time import utcnow

    consumer, consumer_h = register_and_login("Single Consumer", "single-cons@example.com", role="consumer")
    provider, provider_h = register_and_login("Single Provider", "single-prov@example.com", role="provider")

    assert consumer["assigned_roles"] == ["CONSUMER"]
    assert consumer["active_mode"] == "CONSUMER"
    assert provider["assigned_roles"] == ["PROVIDER"]
    assert provider["active_mode"] == "PROVIDER"

    # Consumer-only cannot switch to PROVIDER or access provider endpoints
    assert (
        client.put("/api/auth/active-mode", headers=consumer_h, json={"active_mode": "PROVIDER"}).status_code == 403
    )
    assert client.get("/api/provider/dashboard", headers=consumer_h).status_code == 403

    # Provider creates an event resource
    res = client.post(
        "/api/resources",
        headers=provider_h,
        json={
            "domain_slug": "event_booking",
            "title": "Provider Only Conf",
            "description": "Strict RBAC check",
            "location": "Bengaluru",
            "details": {
                "event_date": (utcnow() + timedelta(days=3)).isoformat(),
                "venue": "Main Hall",
                "capacity": 20,
            },
        },
    )
    assert res.status_code == 201
    res_id = res.get_json()["data"]["resource"]["id"]

    # Provider-only cannot switch to CONSUMER or call consumer reservation endpoints
    assert (
        client.put("/api/auth/active-mode", headers=provider_h, json={"active_mode": "CONSUMER"}).status_code == 403
    )
    assert client.get("/api/reservations/my", headers=provider_h).status_code == 403
    assert (
        client.post(f"/api/resources/{res_id}/holds", headers=provider_h, json={"quantity": 1}).status_code == 403
    )


def test_dual_role_enabling_switching_persistence_and_isolation(client, register_and_login):
    from datetime import timedelta
    from app.utils.time import utcnow

    user, user_h = register_and_login("Dual Ready", "dual-user@example.com", role="consumer", password="Password123!")
    _, other_prov_h = register_and_login("Other Prov", "other-prov-dual@example.com", role="provider")
    original_id = user["id"]

    # Cannot self-assign ADMIN
    admin_attempt = client.post("/api/auth/roles/enable", headers=user_h, json={"role": "ADMIN"})
    assert admin_attempt.status_code == 403

    # Enable PROVIDER on existing Consumer account (preserves user ID, creates provider profile)
    enable_prov = client.post(
        "/api/auth/roles/enable",
        headers=user_h,
        json={"role": "PROVIDER", "organization_name": "Dual Labs", "provider_type": "ai_lab"},
    )
    assert enable_prov.status_code == 200
    prov_data = enable_prov.get_json()["data"]
    assert prov_data["user"]["id"] == original_id
    assert prov_data["user"]["assigned_roles"] == ["CONSUMER", "PROVIDER"]
    assert prov_data["user"]["active_mode"] == "PROVIDER"
    dual_h = {"Authorization": f"Bearer {prov_data['access_token']}"}

    # Newly enabled provider can publish resources & view own Provider Dashboard
    created = client.post(
        "/api/resources",
        headers=dual_h,
        json={
            "domain_slug": "ev_charging",
            "title": "Dual Owner Charger",
            "description": "Fast CCS2 hub",
            "location": "Hyderabad",
            "price_per_unit": 15,
            "details": {"station_name": "Dual Owner", "connector_type": "CCS2", "power_capacity_kw": 120, "port_count": 2},
        },
    )
    assert created.status_code == 201
    res_id = created.get_json()["data"]["resource"]["id"]

    other_dash = client.get("/api/provider/dashboard", headers=other_prov_h).get_json()["data"]
    assert all(r["id"] != res_id for r in other_dash["resources"])

    # Switch to CONSUMER mode and confirm active_mode persists across /me and re-login
    sw_cons = client.put("/api/auth/active-mode", headers=dual_h, json={"active_mode": "CONSUMER"})
    assert sw_cons.status_code == 200
    assert sw_cons.get_json()["data"]["user"]["active_mode"] == "CONSUMER"
    assert client.get("/api/auth/me", headers=dual_h).get_json()["data"]["user"]["active_mode"] == "CONSUMER"

    # Switch back to PROVIDER, logout & re-login -> active_mode remains PROVIDER
    sw_prov = client.put("/api/auth/active-mode", headers=dual_h, json={"active_mode": "PROVIDER"})
    assert sw_prov.status_code == 200
    relogin = client.post("/api/auth/login", json={"email": "dual-user@example.com", "password": "Password123!"})
    assert relogin.status_code == 200
    assert relogin.get_json()["data"]["user"]["active_mode"] == "PROVIDER"
    assert relogin.get_json()["data"]["user"]["assigned_roles"] == ["CONSUMER", "PROVIDER"]

    # Provider-only user enabling CONSUMER keeps same ID and can hold resources
    prov_only, prov_only_h = register_and_login("Prov Expanding", "prov-expand@example.com", role="provider")
    en_cons = client.post("/api/auth/roles/enable", headers=prov_only_h, json={"role": "CONSUMER"})
    assert en_cons.status_code == 200
    cons_user = en_cons.get_json()["data"]["user"]
    assert cons_user["id"] == prov_only["id"]
    assert cons_user["assigned_roles"] == ["CONSUMER", "PROVIDER"]
    assert cons_user["active_mode"] == "CONSUMER"

    hold_attempt = client.post(
        f"/api/resources/{res_id}/holds",
        headers=prov_only_h,
        json={"slot_start": (utcnow() + timedelta(hours=2)).isoformat(), "duration_minutes": 60},
    )
    assert hold_attempt.status_code == 201
