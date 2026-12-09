# SeatSure – Universal Multi-Domain Resource Reservation & Allocation Platform

SeatSure is a production-style, database-driven reservation platform supporting **six specialized resource domains** powered by one shared, concurrency-safe PostgreSQL reservation engine—preserving 100% of the original Event Booking platform and its five core guarantees (**G1–G5**).

---

## Six Domain Modules & Allocation Strategies

| Domain | Slug | Allocation Strategy | Key Domain Attributes |
| --- | --- | --- | --- |
| **Event Booking** | `event_booking` | Quantity-based pool | Event type (`conference`, `workshop`, `college_fest`, `hackathon`, `seminar`, `concert`), ticket category, venue, date, seat capacity |
| **AI & GPU Compute** | `ai_gpu_compute` | Multi-metric compute pool | GPU model & count, VRAM, CPU cores, RAM, storage, compute duration, job priority |
| **EV Charging** | `ev_charging` | Unique port + time-slot | Station name, connector type (`CCS2`, `CHAdeMO`, `Type2`, `NACS`), port IDs, power capacity (kW), charging duration |
| **Research & Lab Equipment** | `lab_equipment` | Unique instrument + time-slot | Laboratory name, equipment IDs, equipment category, supervisor, max usage duration |
| **Smart Parking** | `smart_parking` | Unique slot + time window | Facility name, parking zone, slot IDs, vehicle type, EV compatibility, entry/exit times |
| **Warehouse & Logistics** | `warehouse_logistics` | Hybrid dock window + capacity | Warehouse name, dock IDs, truck ID, cargo type, arrival time, loading/unloading durations, dock capacity |

---

## Roles & Access Control

- **Consumer** *(maps legacy `user`)*: Browse domains & resources, inspect live availability, create timed holds, confirm idempotently, cancel reservations, view history.
- **Provider** *(maps legacy `organizer`)*: Publish resources across any of the 6 domains, manage units/capacity/maintenance state, view incoming reservations and reconciliation status.
- **Admin**: Manage users (activate/suspend/assign roles), approve or suspend providers, enable/disable domains & configure per-domain hold TTLs, monitor platform resources/reservations, inspect audit logs, and run global inventory reconciliation.

---

## Original Five Guarantees (G1–G5) Preserved Across All Domains

1. **G1 – Zero Overselling**: Every reservation hold acquires PostgreSQL `SELECT ... FOR UPDATE` locks in strict order (`Resource` → `Availability` / `Compute` / `ResourceUnit` → `ResourceHold`/`ResourceAllocation`). Database `CHECK` constraints enforce `remaining >= 0` across seats, compute metrics, and dock capacities.
2. **G2 – Automatic Hold Expiration**: Default 120s hold TTL (configurable per domain by Admin). Enforced via both lazy in-transaction expiration and a background daemon sweeper across legacy `holds` and multi-domain `resource_holds`.
3. **G3 – Database-Enforced Idempotency**: `bookings`, `reservations`, and `idempotency_records` enforce uniqueness on `(user_id, idempotency_key)` and `(hold_id)`. Retries return the original reservation; reusing a key for a different hold returns `409 Conflict`.
4. **G4 – Server-Side Authorization**: Identity and roles come exclusively from validated JWTs (`get_jwt_identity()`), with server-side ownership, provider approval, email-verification check, and admin guards (`401`/`403`).
5. **G5 – Inventory Reconciliation**: Verified across quantity counters, 5-metric compute pools, seat-map allocations, and zero-overlap unit time-slots.

---

## Security & Innovation Features

- **Registration 6-Digit Email OTP & Password Reset**: Salted/hashed OTPs with 5-minute TTL, 60-second resend cooldown, max 5 attempts (`429`), plus SHA-256 single-use password reset tokens (`15-minute` expiry, generic anti-enumeration responses) delivered via configurable SMTP (`smtplib`).
- **Interactive Domain-Specific Selectors**: Row/zone/accessibility venue seat map (`event_booking`), visual GPU cluster node & compatibility selector (`ai_gpu_compute`), fast-charger port/duration selector (`ev_charging`), laboratory bench & supervisor approval selector (`lab_equipment`), entrance/EV/covered/ADA bay map (`smart_parking`), and fleet loading-dock bay selector (`warehouse_logistics`).
- **Innovative Operations**: Rule-based resource recommendations with explanations (explicitly non-ML), Smart Waitlist release offers & claiming, Group Reservations cohort holds, Flexible Rescheduling preserving original slots on conflicts, Real-time Notification Bell (`15s` polling + read endpoints), Maintenance-aware availability & consumer alerts, Provider approval workflow, Cryptographic QR Smart Check-In (`qrcode.react` + `/api/checkin/verify`), and statistical Demand & Green Telemetry analytics.

---

## Key API Endpoints

### Legacy Event APIs (Preserved)
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `POST /api/events`, `GET /api/events`, `GET /api/events/:id`, `PUT /api/events/:id`, `DELETE /api/events/:id`, `GET /api/events/:id/availability`
- `POST /api/events/:id/holds`, `GET /api/holds`, `GET /api/holds/:id`, `POST /api/holds/:id/confirm`, `POST /api/holds/:id/cancel`
- `GET /api/bookings/my`, `GET /api/bookings/:id`, `POST /api/bookings/:id/cancel`
- `GET /api/organizer/dashboard`, `GET /api/organizer/events`

### Auth Enhancements & Innovation APIs
- **Auth Security**: `POST /api/auth/verify-email`, `POST /api/auth/resend-otp`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`
- **Seat Map & Recommendations**: `GET /api/events/:id/seat-map`, `GET /api/recommendations`
- **Waitlist & Groups**: `POST /api/resources/:id/waitlist`, `GET /api/waitlist/my`, `POST /api/waitlist/:id/claim`, `POST /api/waitlist/:id/cancel`, `POST /api/groups`, `GET /api/groups/my`, `POST /api/groups/:id/respond`, `POST /api/groups/:id/confirm`, `POST /api/groups/:id/cancel`
- **Reschedule, Notifications, Check-In & Analytics**: `POST /api/reservations/:id/reschedule`, `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all`, `POST /api/provider/resources/:id/maintenance`, `POST /api/provider/reservations/:id/decision`, `POST /api/checkin/verify`, `GET /api/analytics/demand`, `GET /api/analytics/green`

### Multi-Domain, Provider & Admin APIs
- **Domains**: `GET /api/domains`, `GET /api/domains/:slug`
- **Resources**: `GET /api/resources`, `POST /api/resources`, `GET /api/resources/:id`, `PUT /api/resources/:id`, `DELETE /api/resources/:id`, `GET /api/resources/:id/availability`, `POST /api/resources/:id/holds`
- **Reservations**: `GET /api/reservations/holds`, `GET /api/reservations/holds/:id`, `POST /api/reservations/holds/:id/confirm`, `POST /api/reservations/holds/:id/cancel`, `GET /api/reservations/my`, `GET /api/reservations/:id`, `POST /api/reservations/:id/cancel`
- **Provider Console**: `GET /api/provider/dashboard`, `GET /api/provider/resources`, `GET /api/provider/reservations`
- **Admin Governance**: `GET /api/admin/overview`, `GET/PATCH /api/admin/users`, `GET /api/admin/providers`, `PATCH /api/admin/providers/:id/status`, `GET/PATCH /api/admin/domains`, `GET /api/admin/resources`, `GET /api/admin/reservations`, `GET /api/admin/audit-logs`, `GET /api/admin/reconciliation`

---

## Local Installation & Running (Windows PowerShell)

### 1. Start PostgreSQL 17
```powershell
& "$env:LOCALAPPDATA\pgsql17\pgsql\bin\pg_ctl.exe" -D "$env:LOCALAPPDATA\pgsql17\data" -l "$env:LOCALAPPDATA\pgsql17\pg.log" -o "-p 5432" start
```

### 2. Migrate, Seed & Start Backend (`http://localhost:5000`)
```powershell
cd backend
.\.venv\Scripts\flask.exe --app run.py db upgrade
.\.venv\Scripts\flask.exe --app run.py seed --admin-email admin@seatsure.local --admin-password AdminPass123!
.\.venv\Scripts\python.exe run.py
```

### 3. Start Frontend (`http://localhost:5173`)
```powershell
cd frontend
npm run dev
```

---

## Running Automated Tests

### Backend Pytest Suite (PostgreSQL Required)
```powershell
cd backend
.\.venv\Scripts\pytest.exe -v
```
*(Offline unit tests only: `.\.venv\Scripts\pytest.exe -m unit -v`)*

### Frontend Vitest & Build
```powershell
cd frontend
npm test
npm run build
```

---

## Deployment
- **Render Blueprint**: [render.yaml](file:///c:/Users/coder/OneDrive/Desktop/Seat%20Sure/render.yaml) configures Render PostgreSQL + Gunicorn (`flask --app run.py db upgrade && flask --app run.py seed` can be run in build/release).
- **Vercel Frontend**: Set root directory to `frontend`, set `VITE_API_BASE_URL` to your Render API URL (`https://<service>.onrender.com/api`), and [vercel.json](file:///c:/Users/coder/OneDrive/Desktop/Seat%20Sure/frontend/vercel.json) handles SPA routing.
