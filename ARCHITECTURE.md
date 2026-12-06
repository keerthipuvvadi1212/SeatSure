# SeatSure – System Architecture & Design

## 1. Overview
SeatSure is a concurrent event ticketing and seat reservation system built with React (Vite, JSX, Tailwind CSS), Python Flask REST API, SQLAlchemy + Alembic (`Flask-Migrate`), and PostgreSQL.

## 2. Core Guarantees
1. **G1 – No Overselling**: `active_holds + confirmed_bookings <= event.capacity` enforced at the database level via `SELECT ... FOR UPDATE` row locking on `events`, `CHECK` constraints (`remaining_seats >= 0`, `remaining_seats <= capacity`, `quantity > 0`), and atomic transactions.
2. **G2 – Automatic Hold Expiration**: Configurable TTL (default 120s). Implemented via both **lazy expiration** inside inventory-mutating/reading transactions and a **background sweeper** thread using row-level locking. Seats are restored exactly once.
3. **G3 – Idempotent Confirmation**: `bookings` enforces `UNIQUE (user_id, idempotency_key)` and `UNIQUE (hold_id)`. Confirming an already-confirmed hold with the same key returns the original booking; reusing a key for a different hold returns `409 Conflict`.
4. **G4 – Server-Side Authorization**: Identity is derived solely from validated JWT claims (`get_jwt_identity()`). Ownership and role checks (`user` vs `organizer`) execute server-side on every protected endpoint (`401`/`403`).
5. **G5 – Inventory Reconciliation**: `event.remaining_seats == event.capacity - SUM(active holds) - SUM(confirmed bookings)` verified on every hold, confirm, expire, and cancel transition.

## 3. Lock Ordering Protocol (Deadlock Prevention)
Every mutating inventory transaction follows a strict total lock order:
1. Lock the `events` row (`SELECT ... FOR UPDATE`)
2. Lock any target `holds` or `bookings` rows (`SELECT ... FOR UPDATE`)

Because no transaction locks a `Hold` or `Booking` before locking its parent `Event`, circular lock waits cannot occur.

## 4. Database Schema (PostgreSQL, UTC Timestamps)
- **`users`**: `id` (UUID PK), `full_name`, `email` (UNIQUE), `password_hash`, `role` (`'user'|'organizer'`), `created_at`
- **`events`**: `id` (UUID PK), `organizer_id` (FK -> `users.id`), `name`, `description`, `location`, `event_date`, `capacity` (`> 0`), `remaining_seats` (`0..capacity`), `created_at`
- **`holds`**: `id` (UUID PK), `user_id` (FK -> `users.id`), `event_id` (FK -> `events.id`), `quantity` (`> 0`), `status` (`'active'|'confirmed'|'cancelled'|'expired'`), `expires_at`, `created_at`
- **`bookings`**: `id` (UUID PK), `reference_code` (UNIQUE, e.g. `SS-XXXXXXXX`), `user_id` (FK -> `users.id`), `event_id` (FK -> `events.id`), `hold_id` (FK -> `holds.id`, UNIQUE), `quantity` (`> 0`), `idempotency_key`, `status` (`'confirmed'|'cancelled'`), `created_at`, `UNIQUE (user_id, idempotency_key)`

## 5. Folder Structure
- `backend/app/`: `models/`, `routes/`, `services/`, `middleware/`, `utils/`, `config.py`, `extensions.py`
- `backend/migrations/`: Alembic database migrations
- `backend/tests/`: Pytest API, concurrency, expiration, idempotency, authorization, and reconciliation suites
- `frontend/src/`: `components/`, `pages/`, `layouts/`, `services/`, `hooks/`, `context/`, `utils/`, `assets/`
