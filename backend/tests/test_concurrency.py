from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
import threading
from sqlalchemy import func, select
from app.extensions import db
from app.models.booking import Booking
from app.models.event import Event
from app.models.hold import Hold
from app.utils.time import utcnow


def test_50_concurrent_hold_requests_never_oversell(app, client, register_and_login):
    _, org_headers = register_and_login("Org Concurrency", "org-conc@example.com", role="organizer")

    event_res = client.post(
        "/api/events",
        headers=org_headers,
        json={
            "name": "High Concurrency Concert",
            "description": "Capacity 10 stress test",
            "location": "Mumbai",
            "event_date": (utcnow() + timedelta(days=5)).isoformat(),
            "capacity": 10,
        },
    )
    assert event_res.status_code == 201
    event_id = event_res.get_json()["data"]["event"]["id"]

    # Pre-register 50 distinct buyers so every thread simulates an independent user
    user_headers_list = []
    for idx in range(50):
        _, headers = register_and_login(f"Buyer {idx}", f"buyer-{idx}@example.com", role="user")
        user_headers_list.append(headers)

    num_threads = 50
    barrier = threading.Barrier(num_threads)

    def attempt_hold(headers):
        local_client = app.test_client()
        barrier.wait(timeout=10)
        resp = local_client.post(
            f"/api/events/{event_id}/holds",
            headers=headers,
            json={"quantity": 1},
        )
        return resp.status_code, resp.get_json()

    with ThreadPoolExecutor(max_workers=num_threads) as pool:
        results = list(pool.map(attempt_hold, user_headers_list))

    successes = [r for r in results if r[0] == 201]
    failures = [r for r in results if r[0] == 409]
    unexpected = [r for r in results if r[0] not in (201, 409)]

    assert unexpected == []
    assert len(successes) == 10
    assert len(failures) == 40

    # Confirm 5 of those holds concurrently and verify total allocated never exceeds 10
    confirm_barrier = threading.Barrier(5)

    def attempt_confirm(idx_and_hold):
        idx, hold_payload = idx_and_hold
        hold_id = hold_payload[1]["data"]["hold"]["id"]
        local_client = app.test_client()
        confirm_barrier.wait(timeout=10)
        return local_client.post(
            f"/api/holds/{hold_id}/confirm",
            headers={**user_headers_list[0], "Idempotency-Key": f"k-{idx}"},
        ).status_code

    # Confirm each winning hold using its own user token
    winning_indices_and_headers = []
    for idx, (status, body) in enumerate(results):
        if status == 201:
            winning_indices_and_headers.append((idx, user_headers_list[idx], body["data"]["hold"]["id"]))

    confirm_subset = winning_indices_and_headers[:5]
    confirm_barrier = threading.Barrier(len(confirm_subset))

    def confirm_owned(item):
        idx, headers, hold_id = item
        local_client = app.test_client()
        confirm_barrier.wait(timeout=10)
        return local_client.post(
            f"/api/holds/{hold_id}/confirm",
            headers={**headers, "Idempotency-Key": f"conc-confirm-{idx}"},
        ).status_code

    with ThreadPoolExecutor(max_workers=5) as pool:
        confirm_statuses = list(pool.map(confirm_owned, confirm_subset))

    assert confirm_statuses == [200] * 5

    with app.app_context():
        event = db.session.get(Event, event_id)
        active_holds = db.session.execute(
            select(func.coalesce(func.sum(Hold.quantity), 0)).where(
                Hold.event_id == event_id, Hold.status == "active"
            )
        ).scalar_one()
        confirmed_bookings = db.session.execute(
            select(func.coalesce(func.sum(Booking.quantity), 0)).where(
                Booking.event_id == event_id, Booking.status == "confirmed"
            )
        ).scalar_one()

        assert event.remaining_seats == 0
        assert active_holds == 5
        assert confirmed_bookings == 5
        assert active_holds + confirmed_bookings <= event.capacity
        assert event.remaining_seats == event.capacity - active_holds - confirmed_bookings


def test_concurrent_multi_seat_holds_respect_capacity(app, client, register_and_login):
    _, org_headers = register_and_login("Org Multi", "org-multi@example.com", role="organizer")
    event_id = client.post(
        "/api/events",
        headers=org_headers,
        json={
            "name": "Batch Seat Workshop",
            "description": "Capacity 10, batch size 3",
            "location": "Hyderabad",
            "event_date": (utcnow() + timedelta(days=5)).isoformat(),
            "capacity": 10,
        },
    ).get_json()["data"]["event"]["id"]

    buyers = [register_and_login(f"Batch {i}", f"batch-{i}@example.com")[1] for i in range(20)]
    barrier = threading.Barrier(20)

    def req_three(headers):
        local_client = app.test_client()
        barrier.wait(timeout=10)
        return local_client.post(
            f"/api/events/{event_id}/holds",
            headers=headers,
            json={"quantity": 3},
        ).status_code

    with ThreadPoolExecutor(max_workers=20) as pool:
        statuses = list(pool.map(req_three, buyers))

    assert statuses.count(201) == 3
    assert statuses.count(409) == 17

    avail = client.get(f"/api/events/{event_id}/availability").get_json()["data"]["availability"]
    assert avail["remaining_seats"] == 1
    assert avail["active_holds_seats"] == 9
    assert avail["reconciled"] is True
