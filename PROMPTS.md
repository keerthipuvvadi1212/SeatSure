# AI Development Log (`PROMPTS.md`)

This file documents the iterative engineering workflow, prompts, AI outputs, identified gaps, manual fixes/verifications, and real Git commits for **SeatSure**.

---

## Entry 1 – Requirements Analysis, Schema & Concurrency Architecture
- **Date**: 2026-12-06
- **Prompt given to AI**:
  > Analyze the SeatSure requirements (G1–G5: no overselling, automatic hold expiration, idempotent confirmation, server-side authorization, inventory reconciliation) and design the PostgreSQL schema, lock-ordering strategy, REST API surface, and project structure before generating application code.
- **What AI generated**:
  - Proposed a normalized 4-table PostgreSQL schema (`users`, `events`, `holds`, `bookings`) using UUID primary keys, UTC `TIMESTAMPTZ` columns, `CHECK` constraints, and composite indexes on `(event_id, status, expires_at)`.
  - Designed a strict lock-ordering protocol (`Event` row `FOR UPDATE` before `Hold`/`Booking` row `FOR UPDATE`) to eliminate deadlocks between hold creation, confirmation, cancellation, and background expiration.
  - Scoped idempotency via `UNIQUE (user_id, idempotency_key)` and `UNIQUE (hold_id)` on `bookings`.
- **What was incorrect or incomplete**:
  - Initial check on local Windows environment showed no PostgreSQL server running on `localhost:5432` and `psql`/`docker` unavailable on `PATH`, meaning Phase 2 migrations and Phase 5+ PostgreSQL concurrency tests require provisioning a local or hosted PostgreSQL instance before execution.
- **What I personally changed or verified**:
  - Verified local toolchain (`Python 3.13.5`, `Node v24.13.0`, `npm 11.6.2`, `Git 2.52.0`) and confirmed port `5432` is currently closed.
  - Added `reference_code` (`SS-XXXXXXXX`) to `bookings` alongside UUID `id` for user-readable booking reference IDs on the UI.
  - Initialized the Git repository on `main` and documented the architecture in `ARCHITECTURE.md`.
- **Related Git commit**: `5157ba0` (`chore: initialize SeatSure repository with architecture and development log`)

---

## Entry 2 – Database Models, Migrations, Authentication & Events API
- **Date**: 2026-12-07
- **Prompt given to AI**:
  > Implement Phase 2–4 backend modules: SQLAlchemy models (`User`, `Event`, `Hold`, `Booking`) with PostgreSQL constraints and Alembic initial migration, JWT authentication with role checks, and event CRUD + organizer dashboard endpoints.
- **What AI generated**:
  - Created `backend/app/models/` with UUID primary keys, UTC `DateTime(timezone=True)` columns, `CheckConstraint` invariants, `UniqueConstraint`s, and `ix_holds_event_status_expires`.
  - Generated `0001_initial_schema.py` migration and verified PostgreSQL DDL via `flask db upgrade --sql`.
  - Implemented `auth_service.py` / `routes/auth.py` (Werkzeug password hashing, `Flask-JWT-Extended`, `Flask-Limiter`) and `event_service.py` / `routes/events.py` / `routes/organizer.py`.
- **What was incorrect or incomplete**:
  - Initially `backend/app/__init__.py` imported `create_app` without guarding background sweeper startup against Flask debug reloader double-spawning; also `winget` PostgreSQL installation hit UAC stall and running `postgres.exe` outside the sandbox was denied, so `0001_initial_schema.py` was verified via offline Alembic SQL compilation (`--sql`) pending a running PostgreSQL instance.
- **What I personally changed or verified**:
  - Added `WERKZEUG_RUN_MAIN` guard on `start_hold_sweeper(app)` and enforced `ProductionConfig` startup checks for `DATABASE_URL` and non-default secrets.
  - Verified `flask --app run.py db upgrade --sql` emits valid PostgreSQL DDL and `flask --app run.py routes` registers all 19 API endpoints plus `/api/health`.
- **Related Git commit**: `e8a1ed5` (`feat(backend): add models, migrations, API services, routes, and pytest suite`)

---

## Entry 3 – Transactional Seat Holds, Expiration, Idempotency & Reconciliation (G1–G5)
- **Date**: 2026-12-07
- **Prompt given to AI**:
  > Implement Phases 5–7: row-locked seat holds (`SELECT ... FOR UPDATE`), lazy + background expiration sweeper, idempotent hold confirmation, cancellation inventory restoration, server-side authorization, and reconciliation verification.
- **What AI generated**:
  - Implemented `hold_service.py`, `expiration_service.py`, `sweeper.py`, `booking_service.py`, and `reconcile_service.py`.
  - Used `SELECT ... FOR UPDATE` on `Event` first, then `Hold`/`Booking`, with `.execution_options(populate_existing=True)` so SQLAlchemy never serves stale identity-map attributes after lock contention.
- **What was incorrect or incomplete**:
  - Caught a subtle Flask-SQLAlchemy session pitfall: `@require_auth` queries `User` before the route handler, which auto-begins a SQLAlchemy transaction; calling `with db.session.begin():` inside services would raise `InvalidRequestError`. Also caught that `confirm_hold` must distinguish between an idempotent replay (`existing.hold_id == hold.id` -> `200 OK`) and key reuse across different holds (`409 IDEMPOTENCY_KEY_REUSED`).
- **What I personally changed or verified**:
  - Standardized explicit `db.session.commit()` / `db.session.rollback()` transaction boundaries in services instead of nested `db.session.begin()`.
  - Added dual-source `Idempotency-Key` header or body support with conflict detection when both are sent and differ, and verified all modules compile via `python -m compileall app`.
- **Related Git commit**: `e8a1ed5` (`feat(backend): add models, migrations, API services, routes, and pytest suite`)

---

## Entry 4 – React Frontend Implementation (10 Pages, Countdown & Idempotent UI)
- **Date**: 2026-12-07
- **Prompt given to AI**:
  > Build the complete React (JSX-only, Vite, Tailwind CSS, React Router, Axios, Lucide React) frontend with all 10 required pages, live hold countdown timers, real-time availability refresh, toast notifications, and idempotency key persistence.
- **What AI generated**:
  - Created modular `services/`, `context/` (`AuthContext`, `ToastContext`), `hooks/` (`useCountdown`), `layouts/` (`MainLayout`), `components/` (`EventCard`, `HoldCountdownBadge`, `ProtectedRoute`, `StatusBadge`, `EmptyState`, `LoadingSpinner`), and all 10 pages (`LandingPage`, `RegisterPage`, `LoginPage`, `UserDashboardPage`, `EventsPage`, `EventDetailsPage`, `MyBookingsPage`, `OrganizerDashboardPage`, `CreateEventPage`, `NotFoundPage`).
- **What was incorrect or incomplete**:
  - Initially `npm install` timed out inside the offline sandbox and had to be re-run outside the sandbox; also ensured `EventDetailsPage` and `MyBookingsPage` persist a stable `Idempotency-Key` per active `hold.id` so double-clicks or retries send the exact same key rather than generating a new UUID on every click.
- **What I personally changed or verified**:
  - Verified JSX-only codebase (no TypeScript files) and added `frontend/vercel.json` SPA rewrites for all client routes.
  - Added Vitest + React Testing Library component tests in `frontend/src/__tests__/AppComponents.test.jsx`.
- **Related Git commit**: `d0c8a52` (`feat(frontend,docs): add React UI, Vitest suite, Render/Vercel configs, and documentation`)

---

## Entry 5 – Test Suite, Deployment Configs & Verification Status
- **Date**: 2026-12-07
- **Prompt given to AI**:
  > Add comprehensive Pytest suites for auth, inventory, 50-thread concurrency, hold expiration, idempotency, authorization, and reconciliation alongside Render/Vercel configs and README.md.
- **What AI generated**:
  - Created `backend/tests/` (`conftest.py`, `test_validation_unit.py`, `test_auth.py`, `test_events_inventory.py`, `test_concurrency.py`, `test_expiration.py`, `test_idempotency.py`, `test_authorization.py`, `test_reconciliation.py`).
  - Added `render.yaml`, `backend/Procfile`, `frontend/vercel.json`, and `README.md`.
- **What was incorrect or incomplete**:
  - In `conftest.py`, an `autouse` `clean_database` fixture initially depended on the PostgreSQL `app` fixture directly, causing `@pytest.mark.unit` tests to attempt a DB connection. Furthermore, because starting `postgres.exe` outside the sandbox was denied in this environment, the PostgreSQL-backed integration/concurrency tests could not be executed locally against a live server.
- **What I personally changed or verified**:
  - Updated `clean_database` in `conftest.py` to lazily resolve `app` via `request.getfixturevalue("app")` only for non-unit tests, then executed `pytest -m unit -v` (5/5 passed).
  - Verified Alembic PostgreSQL DDL output via `flask --app run.py db upgrade --sql` and frontend tests/build.
- **Related Git commit**: `d0c8a52` (`feat(frontend,docs): add React UI, Vitest suite, Render/Vercel configs, and documentation`)

---

## Entry 6 – Multi-Domain Platform Transformation & Bug Fixes Verified on PostgreSQL 17
- **Date**: 2026-12-08
- **Prompt given to AI**:
  > Transform SeatSure into a Universal Multi-Domain Resource Reservation Platform (Admin, Provider, Consumer roles; 6 domain modules; quantity, compute, unique time-slot, and hybrid dock allocation strategies; shared reservation engine; updated UI and Pytest/Vitest tests) while preserving all original Snovasys Event Booking requirements.
- **What AI generated**:
  - Extended `backend/app/models/` (`Role`, `UserRole`, `Provider`, `DomainCategory`, `Resource`, `ResourceAvailability`, `ResourceUnit`, `TimeSlot`, 6 domain detail tables, `ResourceHold`, `Reservation`, `IdempotencyRecord`, `ResourceAllocation`, `AuditLog`) and created safe migration `0002_multi_domain_platform.py`.
  - Built `reservation_engine/` (`hold_engine.py`, `confirmation_engine.py`, `cancellation_engine.py`, `expiration_engine.py`, `reconciliation_engine.py`, `query_service.py`), `resource_service.py`, `domain_service.py`, `admin_service.py`, and routes for `/api/domains`, `/api/resources`, `/api/reservations`, `/api/provider`, and `/api/admin`.
  - Built React pages (`DomainDiscoveryPage`, `ResourcesPage`, `ResourceDetailsPage`, `ProviderDashboardPage`, `AddResourcePage`, `AdminDashboardPage`) and updated consumer/auth/landing pages.
- **What was incorrect or incomplete**:
  - Live Pytest execution against PostgreSQL 17 revealed two real bugs:
    1. `tests/conftest.py` held a session-scoped `app_context()` open across `yield application`, preventing Flask's `teardown_appcontext` from closing read transactions between tests and causing PostgreSQL `TRUNCATE` to block on an `idle in transaction` connection.
    2. `ResourceAllocation` check constraint `ck_res_alloc_type_valid` allowed `'timeslot'` instead of `'unique_timeslot'` (the `allocation_strategy` value stored by EV charging, lab equipment, and smart parking), causing `IntegrityError` (`409 CONFLICT`) on hold creation.
- **What I personally changed or verified**:
  - Fixed `conftest.py` to exit setup/teardown `app_context()` cleanly and reset test schema via `db.drop_all()`/`db.create_all()`.
  - Fixed `ck_res_alloc_type_valid` in both `app/models/reservation.py` and `migrations/versions/0002_multi_domain_platform.py` and re-applied migrations cleanly.
  - Verified all **21/21 Pytest tests** passing against real PostgreSQL 17, **6/6 Vitest tests** passing, Vite production build passing, and live backend + frontend + Vite proxy communication.
- **Related Git commit**: `1640655` (`feat(platform): transform SeatSure into multi-domain reservation platform with 6 domains, RBAC, and verified PostgreSQL tests`)

---

## Entry 7 – Auth Security (OTP/Reset/SMTP), Interactive Domain Selectors, Innovations & Premium SaaS UI
- **Date**: 2026-12-09
- **Prompt given to AI**:
  > Upgrade the existing SeatSure multi-domain platform without rebuilding or breaking the 6 core domains or Snovasys G1–G5 guarantees: add 6-digit registration OTP email verification, forgot/reset password with single-use hashed tokens, real configurable SMTP delivery, domain-specific interactive resource selection canvases, smart recommendations (rule-based), smart waitlists, group reservations, flexible rescheduling, real-time notifications, statistical demand/green analytics, maintenance mode, approval workflows, QR smart check-in passes, premium navy/indigo/violet glassmorphic UI, and Framer Motion animations respecting `prefers-reduced-motion`.
- **What AI generated**:
  - Backend security & innovation models (`EmailOTP`, `PasswordResetToken`, `WaitlistEntry`, `GroupReservation`, `GroupParticipant`, `Notification`, `MaintenanceWindow`), column extensions across `users`, `resources`, `resource_units`, `holds`, `bookings`, and `reservations`, plus safe Alembic migration `0003_enhancements`.
  - Services (`email_service.py`, `seat_map_service.py`, `waitlist_service.py`, `group_service.py`, `reschedule_service.py`, `notification_service.py`, `insights_service.py`, `innovation_service.py`) and 19 new endpoints on `innovations_bp`, `auth_bp`, and `events_bp`.
  - Frontend JSX upgrades (`VerifyEmailPage`, `ForgotPasswordPage`, `ResetPasswordPage`, `NotificationBell`, `MotionPrimitives`, 6 domain selector components under `components/selectors/`, plus upgraded dashboards, QR passes, and booking workflows).
- **What was incorrect or incomplete**:
  - Initial Alembic revision ID `0003_enhancements_and_innovations` exceeded PostgreSQL's `alembic_version.version_num` `VARCHAR(32)` limit (32 chars), causing `DataError` on `flask db upgrade`.
  - Cross-checking backend services against frontend & tests uncovered mismatched field/route expectations that had to be aligned: `RESET_TOKEN_USED` vs `INVALID_RESET_TOKEN`, `Notification.event_type` (`waitlist_available`), waitlist payload `requested_quantity` & status `"offered"`, `GroupReservation.status === "forming"`, `rec.resource` nesting in recommendations, and `checkin_token=None` while `approval_status == "pending_approval"`.
- **What I personally changed or verified**:
  - Shortened Alembic revision ID to `0003_enhancements` (applied cleanly to PostgreSQL 17 `seatsure` DB).
  - Updated all mismatched test and frontend keys (`requested_quantity`, `"offered"`, `"forming"`, `rec.resource`, `waitlist_available`, `/api/reservations/holds/:id/confirm`).
  - Executed **32/32 PostgreSQL Pytest tests**, **8/8 Vitest tests**, Vite production build (`npm run build`), and live E2E verification (`127.0.0.1:5000` + `127.0.0.1:5173` Vite `/api` proxy).
- **Related Git commit**: `7d459e6` (`feat(platform): add OTP/reset auth security, interactive 6-domain selectors, innovation engines & premium SaaS UI`)
