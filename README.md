# SeatSure – Concurrent Event Booking & Reservation System

SeatSure is a production-style, database-driven event ticketing and reservation platform built to handle concurrent seat demand safely without overselling, duplicate bookings, or stale inventory.

---

## Key Features

### Attendee Experience
- **Account Registration & JWT Login** (`user` and `organizer` roles)
- **Live Event Discovery** with search, venue filtering, availability filters, and automatic inventory refresh
- **Atomic Timed Seat Holds** (default 120-second TTL) with a live per-second countdown timer
- **Idempotent Confirmation** preventing duplicate bookings on network retries or concurrent clicks
- **Self-Service Cancellations** for both active holds and confirmed bookings, returning seats once
- **Booking History & Reference Codes** (`SS-XXXXXXXX`) grouped by active holds, confirmed, cancelled, and expired

### Organizer Experience
- **Event Publishing & Editing** with capacity protection (prevents shrinking capacity below already held/booked seats)
- **Organizer Analytics Dashboard** showing total capacity, available seats, active holds, and confirmed orders
- **Live Inventory Reconciliation Indicator** verifying `remaining_seats == capacity - active_holds - confirmed_bookings`

---

## Technology Stack

- **Frontend**: React 18, Vite, JavaScript (JSX), Tailwind CSS, React Router v6, Axios, Lucide React, Vitest + React Testing Library
- **Backend**: Python 3, Flask 3, Flask-JWT-Extended, Flask-SQLAlchemy, Flask-Migrate (Alembic), Flask-CORS, Flask-Limiter, Werkzeug, Gunicorn
- **Database**: PostgreSQL (UTC `TIMESTAMP WITH TIME ZONE`, `UUID` primary keys, `CHECK` and `UNIQUE` constraints)
- **Testing**: Pytest (unit, API, concurrency, expiration, idempotency, authorization, reconciliation) + Vitest

---

## Architecture & Guarantees (G1–G5)

1. **G1 – Zero Overselling**: Seat holds acquire a PostgreSQL `SELECT ... FOR UPDATE` row lock on the `events` row inside an ACID transaction, lazily expire stale holds, verify `remaining_seats >= quantity`, decrement `remaining_seats`, and insert the `holds` row atomically. Database `CHECK` constraints enforce `remaining_seats >= 0` and `remaining_seats <= capacity`.
2. **G2 – Automatic Hold Expiration**: Each hold expires after `HOLD_TTL_SECONDS` (default `120s`). Both a background daemon sweeper and lazy in-transaction expiration restore seats exactly once by locking `Event` first, then `Hold` (`FOR UPDATE`).
3. **G3 – Idempotent Confirmation**: `bookings` enforces `UNIQUE (user_id, idempotency_key)` and `UNIQUE (hold_id)`. Confirming the same hold with the same `Idempotency-Key` returns the original booking (`200 OK`); reusing a key across different holds returns `409 Conflict`.
4. **G4 – Server-Side Authorization**: Authenticated identity (`user_id`, `role`) is extracted strictly from the validated JWT (`get_jwt_identity()`). Ownership and role checks execute server-side on every protected endpoint (`401`/`403`).
5. **G5 – Inventory Reconciliation**: Every hold, confirmation, expiration, and cancellation preserves:
   ```text
   available_seats = capacity - active_holds - confirmed_bookings
   ```

### Deadlock Prevention
Every inventory-mutating transaction locks rows in strict global order: **`events` → `holds` / `bookings`**. This eliminates circular lock waits between concurrent holds, confirmations, cancellations, and expiration sweeps.

---

## Database Schema

- **`users`**: `id` (UUID PK), `full_name`, `email` (UNIQUE), `password_hash`, `role` (`user | organizer`), `created_at`
- **`events`**: `id` (UUID PK), `organizer_id` (FK → `users.id`), `name`, `description`, `location`, `event_date`, `capacity` (`> 0`), `remaining_seats` (`0..capacity`), `created_at`
- **`holds`**: `id` (UUID PK), `user_id` (FK), `event_id` (FK), `quantity` (`> 0`), `status` (`active | confirmed | cancelled | expired`), `expires_at`, `created_at`
- **`bookings`**: `id` (UUID PK), `reference_code` (UNIQUE `SS-XXXXXXXX`), `user_id` (FK), `event_id` (FK), `hold_id` (FK, UNIQUE), `quantity` (`> 0`), `idempotency_key`, `status` (`confirmed | cancelled`), `created_at`, `UNIQUE (user_id, idempotency_key)`

---

## REST API Documentation

### Health
- `GET /api/health` — Service health status

### Authentication
- `POST /api/auth/register` — Register `user` or `organizer` (`201`)
- `POST /api/auth/login` — Authenticate and receive JWT (`200`)
- `GET /api/auth/me` — Fetch authenticated user profile (`200`)

### Events & Availability
- `POST /api/events` — Create event (`organizer` only, `201`)
- `GET /api/events` — Browse/filter events (`search`, `location`, `availability`, `upcoming`)
- `GET /api/events/:id` — Event details + live inventory breakdown
- `PUT /api/events/:id` — Update own event (`organizer` owner only)
- `DELETE /api/events/:id` — Delete own event (blocked if active holds or bookings exist)
- `GET /api/events/:id/availability` — Live inventory & G5 reconciliation snapshot

### Holds
- `POST /api/events/:id/holds` — Atomically hold `quantity` seats (`201`)
- `GET /api/holds` — List current user's holds (optional `?status=`)
- `GET /api/holds/:id` — Fetch single hold owned by current user
- `POST /api/holds/:id/confirm` — Idempotently confirm hold into booking (`Idempotency-Key` header or body)
- `POST /api/holds/:id/cancel` — Cancel active hold and restore seats

### Bookings
- `GET /api/bookings/my` — List current user's bookings (optional `?status=`)
- `GET /api/bookings/:id` — Fetch single booking owned by current user
- `POST /api/bookings/:id/cancel` — Cancel confirmed booking and restore seats

### Organizer Console
- `GET /api/organizer/dashboard` — Aggregated metrics + per-event inventory stats (`organizer` only)
- `GET /api/organizer/events` — Organizer's events with reconciliation status (`organizer` only)

---

## Local Setup & Installation

### 1. Prerequisites
- Python 3.11+
- Node.js 20+
- PostgreSQL 15+

Create local databases:
```sql
CREATE DATABASE seatsure;
CREATE DATABASE seatsure_test;
```

### 2. Backend Setup
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env` with your PostgreSQL credentials and strong secrets (`SECRET_KEY`, `JWT_SECRET_KEY`).

Run database migrations:
```bash
flask --app run.py db upgrade
```

Start the Flask API:
```bash
python run.py
```

### 3. Frontend Setup
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```
Open `http://localhost:5173`.

---

## Running Tests

### Backend Tests (Pytest)
Unit tests (no database required):
```bash
cd backend
pytest -m unit -v
```

Full integration, concurrency (50 simultaneous threads), expiration, idempotency, authorization, and reconciliation suite (requires PostgreSQL at `TEST_DATABASE_URL`):
```bash
cd backend
pytest -v
```

### Frontend Tests (Vitest) & Build
```bash
cd frontend
npm test
npm run build
```

---

## Deployment

### PostgreSQL + Backend (Render)
This repository includes a `render.yaml` Blueprint:
1. Push the repository to GitHub (keep private if required by challenge rules).
2. In Render, create a new **Blueprint** pointing to your repo (or create a PostgreSQL database + Web Service with `rootDir: backend`).
3. Build command: `pip install -r requirements.txt && flask --app run.py db upgrade`
4. Start command: `gunicorn --bind 0.0.0.0:$PORT --workers 2 --threads 8 --timeout 60 run:app`
5. Set `CORS_ORIGINS` to your deployed Vercel frontend URL.

### Frontend (Vercel)
1. Import the repository in Vercel with **Root Directory** set to `frontend`.
2. Framework preset: **Vite** (`npm run build`, output `dist`).
3. Set environment variable `VITE_API_BASE_URL` to `https://<your-render-service>.onrender.com/api`.
4. `frontend/vercel.json` handles client-side React Router rewrites.

---

## Known Limitations
- Rate limiting (`Flask-Limiter`) defaults to `memory://` storage; for multi-instance horizontal scaling across separate containers, set `RATELIMIT_STORAGE_URI` to a managed Redis URL.
- Live availability on the frontend refreshes via periodic polling (15s) and explicit refresh actions rather than WebSockets.
