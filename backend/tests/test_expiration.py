from datetime import timedelta
import time
from app.extensions import db
from app.models.hold import Hold
from app.services.expiration_service import sweep_expired_holds
from app.utils.time import utcnow


def test_hold_expiration_releases_seats_once_and_blocks_confirm(app, client, register_and_login):
    _, org_headers = register_and_login("Org Exp", "org-exp@example.com", role="organizer")
    _, user_headers = register_and_login("Buyer Exp", "buyer-exp@example.com", role="user")

    event_id = client.post(
        "/api/events",
        headers=org_headers,
        json={
            "name": "Expiring Hold Event",
            "description": "Expiration verification",
            "location": "Pune",
            "event_date": (utcnow() + timedelta(days=3)).isoformat(),
            "capacity": 5,
        },
    ).get_json()["data"]["event"]["id"]

    # Use short TTL via app config override for real TTL expiration test
    original_ttl = app.config["HOLD_TTL_SECONDS"]
    app.config["HOLD_TTL_SECONDS"] = 1
    try:
        hold_res = client.post(
            f"/api/events/{event_id}/holds",
            headers=user_headers,
            json={"quantity": 3},
        )
        assert hold_res.status_code == 201
        hold_id = hold_res.get_json()["data"]["hold"]["id"]

        # Wait past TTL
        time.sleep(1.3)

        # Sweeper expires the hold and restores seats
        with app.app_context():
            freed_first = sweep_expired_holds()
            freed_second = sweep_expired_holds()
        assert freed_first == 3
        assert freed_second == 0  # Must never release twice

        avail = client.get(f"/api/events/{event_id}/availability").get_json()["data"]["availability"]
        assert avail["remaining_seats"] == 5
        assert avail["active_holds_seats"] == 0
        assert avail["reconciled"] is True

        # Expired hold cannot be confirmed
        confirm_res = client.post(
            f"/api/holds/{hold_id}/confirm",
            headers={**user_headers, "Idempotency-Key": "exp-confirm-1"},
        )
        assert confirm_res.status_code == 409
        assert confirm_res.get_json()["code"] == "HOLD_EXPIRED"

        # Verify lazy expiration also rejects confirmation if sweeper hadn't run yet
        hold2_id = client.post(
            f"/api/events/{event_id}/holds",
            headers=user_headers,
            json={"quantity": 2},
        ).get_json()["data"]["hold"]["id"]

        with app.app_context():
            h2 = db.session.get(Hold, hold2_id)
            h2.expires_at = utcnow() - timedelta(seconds=5)
            db.session.commit()

        lazy_confirm = client.post(
            f"/api/holds/{hold2_id}/confirm",
            headers={**user_headers, "Idempotency-Key": "exp-confirm-2"},
        )
        assert lazy_confirm.status_code == 409
        assert lazy_confirm.get_json()["code"] == "HOLD_EXPIRED"

        avail2 = client.get(f"/api/events/{event_id}/availability").get_json()["data"]["availability"]
        assert avail2["remaining_seats"] == 5
        assert avail2["reconciled"] is True
    finally:
        app.config["HOLD_TTL_SECONDS"] = original_ttl
