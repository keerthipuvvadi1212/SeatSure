from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
import threading
from sqlalchemy import func, select
from app.extensions import db
from app.models.booking import Booking
from app.utils.time import utcnow


def test_idempotent_confirm_and_key_reuse_rejection(app, client, register_and_login):
    _, org_headers = register_and_login("Org Idem", "org-idem@example.com", role="organizer")
    _, user_headers = register_and_login("User Idem", "user-idem@example.com", role="user")

    event_id = client.post(
        "/api/events",
        headers=org_headers,
        json={
            "name": "Idempotency Summit",
            "description": "G3 test",
            "location": "Chennai",
            "event_date": (utcnow() + timedelta(days=4)).isoformat(),
            "capacity": 10,
        },
    ).get_json()["data"]["event"]["id"]

    hold1_id = client.post(
        f"/api/events/{event_id}/holds",
        headers=user_headers,
        json={"quantity": 2},
    ).get_json()["data"]["hold"]["id"]

    hold2_id = client.post(
        f"/api/events/{event_id}/holds",
        headers=user_headers,
        json={"quantity": 2},
    ).get_json()["data"]["hold"]["id"]

    # Simultaneous duplicate confirmations with the same idempotency key
    barrier = threading.Barrier(12)

    def send_confirm(_):
        local_client = app.test_client()
        barrier.wait(timeout=10)
        resp = local_client.post(
            f"/api/holds/{hold1_id}/confirm",
            headers={**user_headers, "Idempotency-Key": "same-key-001"},
        )
        return resp.status_code, resp.get_json()["data"]["booking"]["id"]

    with ThreadPoolExecutor(max_workers=12) as pool:
        results = list(pool.map(send_confirm, range(12)))

    assert all(code == 200 for code, _ in results)
    booking_ids = {bid for _, bid in results}
    assert len(booking_ids) == 1

    # Sequential replay returns the exact same booking
    replay = client.post(
        f"/api/holds/{hold1_id}/confirm",
        headers={**user_headers, "Idempotency-Key": "same-key-001"},
    )
    assert replay.status_code == 200
    assert replay.get_json()["data"]["booking"]["id"] == next(iter(booking_ids))
    assert replay.get_json()["data"]["idempotent_replay"] is True

    # Reusing same idempotency key for a DIFFERENT hold is rejected
    reused = client.post(
        f"/api/holds/{hold2_id}/confirm",
        headers={**user_headers, "Idempotency-Key": "same-key-001"},
    )
    assert reused.status_code == 409
    assert reused.get_json()["code"] == "IDEMPOTENCY_KEY_REUSED"

    # Confirming hold1 with a DIFFERENT key is also rejected
    diff_key = client.post(
        f"/api/holds/{hold1_id}/confirm",
        headers={**user_headers, "Idempotency-Key": "different-key-999"},
    )
    assert diff_key.status_code == 409
    assert diff_key.get_json()["code"] == "HOLD_ALREADY_CONFIRMED"

    with app.app_context():
        total_bookings = db.session.execute(select(func.count(Booking.id))).scalar_one()
        assert total_bookings == 1
