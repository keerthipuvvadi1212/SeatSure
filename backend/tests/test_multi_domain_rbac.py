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
