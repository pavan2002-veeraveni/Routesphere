# RouteSphere — Testing Strategy & Execution Report

## 1. Test Suites Overview

| Layer | Framework | Location | Scope |
|---|---|---|---|
| **Backend Unit & API** | Vitest + Supertest | `apps/backend/tests/` | State machine, circuit breaker, webhook HMAC, mock outage, RBAC, ownership, dispatch overlap & capacity, tracking outage, idempotency, DB health failure, expired JWT |
| **Tracking Service (Python)** | pytest + FastAPI TestClient | `apps/tracking-service/tests/` | Health/ready, GPS ingestion, duplicate `event_id` idempotency, out-of-order latest projection preservation, invalid coordinates & teleportation jump detection, ETA delay calculation, all 6 GPS simulator scenarios |
| **Route Optimizer (Python)** | pytest + FastAPI TestClient | `apps/route-optimizer/tests/` | Feasible nearest-neighbor + 2-opt sequencing, weight/volume capacity violation reporting without silent stop drop, pickup-before-delivery precedence & time-window violation |
| **Frontend UI & E2E** | Vitest + React Testing Library + Playwright | `apps/frontend/tests/` | Login form validation, demo credential filling, semantic status badges, Playwright E2E spec (`tests/e2e/workflow.spec.ts`) |

## 2. Critical Failure Scenarios Coverage

| # | Scenario | Verified By | Observed Behavior |
|---|---|---|---|
| 1 | Duplicate GPS event | `test_ingest_valid_and_duplicate_idempotency` | Returns `deduplicated=True`, `projection_updated=False`, history count remains 1 |
| 2 | Out-of-order GPS event | `test_out_of_order_gps_preserves_history_without_regressing_latest` | Preserves both events in history; sets `stale_projection_skipped=True`; retains newer latest position |
| 3 | Impossible coordinates / jump | `test_invalid_coordinates_and_unrealistic_jump_rejected` | Rejects `lat=95.5, lng=-200.0` (`INVALID_LATITUDE`, `INVALID_LONGITUDE`) and jump (`UNREALISTIC_JUMP`) |
| 4 | Concurrent driver assignment | `api.test.ts` (Failure Scenario #4) | Transactional row lock + conflict query returns `409 CONFLICT` |
| 5 | Vehicle capacity exceeded | `api.test.ts` (#5) + `test_optimizer.py` | Dispatch returns `409 CONFLICT`; optimizer returns `feasible=False` with `WEIGHT_CAPACITY_EXCEEDED` |
| 6 | Invalid shipment transition | `unit.test.ts` | `CREATED -> DELIVERED` and `DELIVERED -> CANCELLED` throw `ConflictError` (`409`) |
| 7 | Tracking service unavailable | `api.test.ts` (#7) | Returns `503 SERVICE_UNAVAILABLE` and records failure in `background_job_failures` |
| 8 | Route calculation failure | `routes.routes.ts` + `optimizer` | Optimizer never silently drops stops; Express returns `503` when optimizer unreachable |
| 9 | Notification provider outage | `unit.test.ts` | `sendExternalNotification(..., simulateOutage=true)` retries, logs failure, and throws |
| 10 | Queue backlog / worker failure | `workers/runner.ts` | BullMQ `failed` event writes dead-letter diagnostic row to `background_job_failures` |
| 11 | Database connection interruption | `api.test.ts` (#11) | `GET /api/v1/ready` returns `503` with `dependencies.postgresql: "down"` |
| 12 | Expired or revoked JWT token | `api.test.ts` (#12) | Returns `401 UNAUTHORIZED` |

## 3. Observed Execution Results (Local Verification)

- **Python `apps/tracking-service`:** `6 passed` (`python -m pytest -v`)
- **Python `apps/route-optimizer`:** `3 passed` (`python -m pytest -v`)
- **Node/Express `apps/backend`:** `14 passed` across 2 test files (`unit.test.ts`: 5, `api.test.ts`: 9) using mocked Prisma client for isolated DB-independent execution (`npm run test`), plus `tsc --noEmit` and `tsc` build passed with 0 errors.
- **Next.js `apps/frontend`:** `3 passed` (`tests/ui.test.tsx`), `tsc --noEmit` passed, and `next build` compiled and generated all 21 routes cleanly.

> **Environment Scope Note:** PostgreSQL (`5432`), Redis (`6379`), and Docker CLI (`docker` not in host PATH) were not running in the local verification environment. Live multi-container execution (`docker compose up --build -d`), Prisma migrations/seeding against PostgreSQL, and Playwright browser execution against the running stack must be executed in a Docker-enabled or Postgres/Redis-enabled environment.
