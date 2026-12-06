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
- **Related Git commit**: *(Pending initial commit at end of Phase 1)*
