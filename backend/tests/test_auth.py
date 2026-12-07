def test_successful_registration_and_me(client):
    res = client.post(
        "/api/auth/register",
        json={
            "full_name": "Alice Johnson",
            "email": "alice@example.com",
            "password": "Password123!",
            "role": "user",
        },
    )
    assert res.status_code == 201
    payload = res.get_json()
    assert payload["success"] is True
    assert payload["data"]["user"]["email"] == "alice@example.com"
    assert payload["data"]["user"]["role"] == "user"
    assert "password_hash" not in payload["data"]["user"]

    token = payload["data"]["access_token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.get_json()["data"]["user"]["email"] == "alice@example.com"


def test_duplicate_email_rejected(client, register_and_login):
    register_and_login("User One", "dup@example.com")
    res = client.post(
        "/api/auth/register",
        json={
            "full_name": "User Two",
            "email": "DUP@example.com",
            "password": "Password123!",
        },
    )
    assert res.status_code == 409
    assert res.get_json()["code"] == "EMAIL_EXISTS"


def test_login_success_and_invalid_credentials(client, register_and_login):
    register_and_login("Bob Smith", "bob@example.com", password="CorrectPassword1!")

    good = client.post(
        "/api/auth/login",
        json={"email": "bob@example.com", "password": "CorrectPassword1!"},
    )
    assert good.status_code == 200
    assert good.get_json()["data"]["access_token"]

    bad_pw = client.post(
        "/api/auth/login",
        json={"email": "bob@example.com", "password": "WrongPassword!"},
    )
    assert bad_pw.status_code == 401

    bad_email = client.post(
        "/api/auth/login",
        json={"email": "nobody@example.com", "password": "CorrectPassword1!"},
    )
    assert bad_email.status_code == 401


def test_protected_endpoints_require_valid_jwt(client):
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/holds").status_code == 401
    assert client.get("/api/bookings/my").status_code == 401
    assert client.post("/api/events", json={}).status_code == 401
    assert client.get("/api/organizer/dashboard").status_code == 401
