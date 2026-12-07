from datetime import timedelta
from app.extensions import db
from app.models.hold import Hold
from app.services.expiration_service import sweep_expired_holds
from app.utils.time import utcnow


def _assert_reconciled(client, event_id, expected_remaining, expected_holds, expected_bookings):
    snap = client.get(f"/api/events/{event_id}/availability").get_json()["data"]["availability"]
    assert snap["remaining_seats"] == expected_remaining
    assert snap["active_holds_seats"] == expected_holds
    assert snap["confirmed_bookings_seats"] == expected_bookings
    assert snap["reconciled"] is True


def test_full_lifecycle_inventory_reconciliation(app, client, register_and_login):
    _, org_headers = register_and_login("Org Rec", "org-rec@example.com", role="organizer")
    _, u1_headers = register_and_login("U1", "u1@example.com")
    _, u2_headers = register_and_login("U2", "u2@example.com")

    event_id = client.post(
        "/api/events",
        headers=org_headers,
        json={
            "name": "Reconciliation Gala",
            "description": "G5 invariant check",
            "location": "Goa",
            "event_date": (utcnow() + timedelta(days=6)).isoformat(),
            "capacity": 20,
        },
    ).get_json()["data"]["event"]["id"]
    _assert_reconciled(client, event_id, 20, 0, 0)

    h1 = client.post(f"/api/events/{event_id}/holds", headers=u1_headers, json={"quantity": 4}).get_json()["data"]["hold"]["id"]
    _assert_reconciled(client, event_id, 16, 4, 0)

    h2 = client.post(f"/api/events/{event_id}/holds", headers=u2_headers, json={"quantity": 6}).get_json()["data"]["hold"]["id"]
    _assert_reconciled(client, event_id, 10, 10, 0)

    h3 = client.post(f"/api/events/{event_id}/holds", headers=u1_headers, json={"quantity": 5}).get_json()["data"]["hold"]["id"]
    _assert_reconciled(client, event_id, 5, 15, 0)

    # Confirm h1 (4 seats move from active holds -> confirmed bookings; remaining stays 5)
    b1 = client.post(
        f"/api/holds/{h1}/confirm",
        headers={**u1_headers, "Idempotency-Key": "rec-1"},
    ).get_json()["data"]["booking"]["id"]
    _assert_reconciled(client, event_id, 5, 11, 4)

    # Cancel h2 (6 seats restored -> remaining becomes 11)
    client.post(f"/api/holds/{h2}/cancel", headers=u2_headers)
    _assert_reconciled(client, event_id, 11, 5, 4)

    # Expire h3 (5 seats restored -> remaining becomes 16)
    with app.app_context():
        hold3 = db.session.get(Hold, h3)
        hold3.expires_at = utcnow() - timedelta(seconds=10)
        db.session.commit()
        sweep_expired_holds()
    _assert_reconciled(client, event_id, 16, 0, 4)

    # Cancel b1 (4 seats restored -> remaining becomes 20)
    client.post(f"/api/bookings/{b1}/cancel", headers=u1_headers)
    _assert_reconciled(client, event_id, 20, 0, 0)
