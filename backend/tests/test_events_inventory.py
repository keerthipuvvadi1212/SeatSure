from datetime import timedelta
from app.utils.time import utcnow


def _future_iso(days: int = 7) -> str:
    return (utcnow() + timedelta(days=days)).isoformat()


def test_inventory_booking_validation_and_restoration(client, register_and_login):
    _, org_headers = register_and_login("Org One", "org@example.com", role="organizer")
    _, user_headers = register_and_login("Buyer One", "buyer@example.com", role="user")

    event_res = client.post(
        "/api/events",
        headers=org_headers,
        json={
            "name": "Tech Conf 2027",
            "description": "Annual engineering conference",
            "location": "Bengaluru",
            "event_date": _future_iso(),
            "capacity": 10,
        },
    )
    assert event_res.status_code == 201
    event_id = event_res.get_json()["data"]["event"]["id"]

    # Reject zero, negative, and non-integer quantities
    for bad_qty in (0, -1, -5, "2", True):
        bad_res = client.post(
            f"/api/events/{event_id}/holds",
            headers=user_headers,
            json={"quantity": bad_qty},
        )
        assert bad_res.status_code == 400

    # Reject quantity greater than capacity
    too_many = client.post(
        f"/api/events/{event_id}/holds",
        headers=user_headers,
        json={"quantity": 11},
    )
    assert too_many.status_code == 409
    assert too_many.get_json()["code"] == "INSUFFICIENT_SEATS"

    # Valid hold within capacity
    hold_res = client.post(
        f"/api/events/{event_id}/holds",
        headers=user_headers,
        json={"quantity": 4},
    )
    assert hold_res.status_code == 201
    hold_id = hold_res.get_json()["data"]["hold"]["id"]

    avail = client.get(f"/api/events/{event_id}/availability").get_json()["data"]["availability"]
    assert avail["remaining_seats"] == 6
    assert avail["active_holds_seats"] == 4
    assert avail["confirmed_bookings_seats"] == 0
    assert avail["reconciled"] is True

    # Cancel hold restores inventory
    cancel_res = client.post(f"/api/holds/{hold_id}/cancel", headers=user_headers)
    assert cancel_res.status_code == 200
    assert cancel_res.get_json()["data"]["hold"]["status"] == "cancelled"

    avail_after = client.get(f"/api/events/{event_id}/availability").get_json()["data"]["availability"]
    assert avail_after["remaining_seats"] == 10
    assert avail_after["active_holds_seats"] == 0
    assert avail_after["reconciled"] is True

    # Hold -> Confirm -> Cancel booking restores inventory
    hold2 = client.post(
        f"/api/events/{event_id}/holds",
        headers=user_headers,
        json={"quantity": 3},
    ).get_json()["data"]["hold"]
    booking = client.post(
        f"/api/holds/{hold2['id']}/confirm",
        headers={**user_headers, "Idempotency-Key": "confirm-restore-1"},
    ).get_json()["data"]["booking"]
    assert booking["status"] == "confirmed"

    cancel_booking = client.post(
        f"/api/bookings/{booking['id']}/cancel",
        headers=user_headers,
    )
    assert cancel_booking.status_code == 200
    assert cancel_booking.get_json()["data"]["booking"]["status"] == "cancelled"

    avail_final = client.get(f"/api/events/{event_id}/availability").get_json()["data"]["availability"]
    assert avail_final["remaining_seats"] == 10
    assert avail_final["confirmed_bookings_seats"] == 0
    assert avail_final["reconciled"] is True
