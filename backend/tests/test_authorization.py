from datetime import timedelta
from app.utils.time import utcnow


def test_server_side_authorization_enforced(client, register_and_login):
    _, org_a_headers = register_and_login("Org A", "org-a@example.com", role="organizer")
    _, org_b_headers = register_and_login("Org B", "org-b@example.com", role="organizer")
    user_a, user_a_headers = register_and_login("User A", "user-a@example.com", role="user")
    _, user_b_headers = register_and_login("User B", "user-b@example.com", role="user")

    # Normal user cannot create events
    forbidden_create = client.post(
        "/api/events",
        headers=user_a_headers,
        json={
            "name": "Unauthorized Event",
            "description": "Should fail",
            "location": "Delhi",
            "event_date": (utcnow() + timedelta(days=5)).isoformat(),
            "capacity": 20,
        },
    )
    assert forbidden_create.status_code == 403

    # Organizer A creates event
    event_id = client.post(
        "/api/events",
        headers=org_a_headers,
        json={
            "name": "Org A Event",
            "description": "Owned by A",
            "location": "Delhi",
            "event_date": (utcnow() + timedelta(days=5)).isoformat(),
            "capacity": 20,
        },
    ).get_json()["data"]["event"]["id"]

    # Organizer B cannot edit or delete Organizer A's event
    assert client.put(
        f"/api/events/{event_id}",
        headers=org_b_headers,
        json={"name": "Hijacked"},
    ).status_code == 403
    assert client.delete(f"/api/events/{event_id}", headers=org_b_headers).status_code == 403

    # User B holds seats (even if attempting to pass user_id of User A in body, JWT wins)
    hold_res = client.post(
        f"/api/events/{event_id}/holds",
        headers=user_b_headers,
        json={"quantity": 2, "user_id": user_a["id"]},
    )
    assert hold_res.status_code == 201
    hold_b = hold_res.get_json()["data"]["hold"]
    assert hold_b["user_id"] != user_a["id"]

    # User A cannot view, confirm, or cancel User B's hold
    assert client.get(f"/api/holds/{hold_b['id']}", headers=user_a_headers).status_code == 403
    assert (
        client.post(
            f"/api/holds/{hold_b['id']}/confirm",
            headers={**user_a_headers, "Idempotency-Key": "steal-1"},
        ).status_code
        == 403
    )
    assert client.post(f"/api/holds/{hold_b['id']}/cancel", headers=user_a_headers).status_code == 403

    # User B confirms hold -> User A cannot read or cancel User B's booking
    booking_b_id = client.post(
        f"/api/holds/{hold_b['id']}/confirm",
        headers={**user_b_headers, "Idempotency-Key": "legit-b-1"},
    ).get_json()["data"]["booking"]["id"]

    assert client.get(f"/api/bookings/{booking_b_id}", headers=user_a_headers).status_code == 403
    assert client.post(f"/api/bookings/{booking_b_id}/cancel", headers=user_a_headers).status_code == 403
