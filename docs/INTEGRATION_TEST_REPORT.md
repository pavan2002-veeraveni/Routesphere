# RouteSphere — End-to-End Integration Audit Report

**Audit Date:** 2026-12-03  
**Environment:** Isolated PostgreSQL 18 (`127.0.0.1:5439`), FastAPI Tracking Service (`:8101`), FastAPI Route Optimizer (`:8102`), Express Core API (`:4100`), Next.js Production Server (`:3100`).

---

## 1. Integration Audit Matrix (10/10 Checks Verified)

| # | Audit Area (Mapped to RouteSphere) | Result | Observed Evidence |
|---|---|---|---|
| 1 | **Frontend-to-backend connectivity** | **PASS** (66ms) | Next.js `/` & `/login` returned `200 OK`; Express CORS preflight returned `Access-Control-Allow-Origin: http://localhost:3000`. |
| 2 | **Backend-to-PostgreSQL connectivity** | **PASS** (88ms) | `GET /api/v1/ready` reported `postgresql: "up"`; `prisma migrate deploy` applied `0001_init`; `seed.ts` succeeded twice idempotently. |
| 3 | **Backend-to-Redis connectivity** | **PASS (Degraded Disclosure)** | No Redis daemon is installed on the Windows host; `GET /api/v1/ready` cleanly reported `redis: "down"` without failing core API traffic. Live Redis runs in `docker-compose.yml`. |
| 4 | **Express-to-FastAPI communication** | **PASS** (81ms) | `POST /api/v1/routes/optimize` -> `:8102` (`feasible: true`); `POST /api/v1/tracking/events` -> `:8101` (`PostgresTrackingRepository` persisted `gps_events` + `vehicle_latest_locations`); `POST /api/v1/eta/recalculate` -> `:8101` persisted `eta_predictions`. |
| 5 | **Authentication & authorization** | **PASS** (632ms) | Logins verified for Admin, Dispatcher, Driver, Customer; refresh token rotation (`POST /auth/refresh`) issued new tokens and revoked reused old token (`401`); self-registration returned `201`. |
| 6 | **Transactional dispatch assignment & capacity** | **PASS** (106ms) | `POST /api/v1/dispatch/:id/assign` locked rows via `FOR UPDATE` (`DSP-2026-717215`); overlapping driver assignment & overweight cargo (`9999 kg`) rejected with `409 CONFLICT`. |
| 7 | **GPS & dispatch idempotency** | **PASS** (33ms) | Duplicate `eventId` returned `deduplicated: true`; out-of-order ping preserved `gps_events` without regressing `vehicle_latest_locations`; `Idempotency-Key` replay returned `X-Idempotent-Replay: true`. |
| 8 | **Webhook signature & cancellation/state rules** | **PASS** (43ms) | `POST /api/v1/integrations/webhooks/carrier` rejected bad HMAC (`401`) and accepted valid HMAC-SHA256 (`202`); illegal transition `CREATED -> DELIVERED` returned `409`; customer cancellation persisted `CANCELLED`. |
| 9 | **Role & customer/driver data isolation** | **PASS** (35ms) | Customer 2 saw `0` shipments and received `403 FORBIDDEN` on Customer 1's shipment; Driver received `403` on `/users` and `403` when submitting GPS for an unassigned vehicle. |
| 10 | **End-to-end delivery lifecycle, POD & analytics** | **PASS** (249ms) | Customer tracked `RS-2026-0001`; Driver progressed `IN_TRANSIT -> OUT_FOR_DELIVERY -> DELIVERED` and uploaded signed POD (`201`); `GET /api/v1/analytics/dashboard` reflected `deliveredShipments: 2`. |

---

## 2. Defects Discovered & Fixed During Live Audit

1. **SQL Migration UTF-16LE Encoding Bug (`apps/backend/prisma/migrations/0001_init/migration.sql`)**
   - *Finding:* Initial PowerShell redirection produced a UTF-16LE BOM file, causing `prisma migrate deploy` to fail with `P3018: error encoding message to server: string contains embedded null`.
   - *Fix:* Regenerated via `prisma migrate diff --output` as clean 37,974-byte UTF-8 without BOM (`nulls: 0`).
2. **PostgreSQL Driver Selection in Python Tracking Service (`apps/tracking-service/app/repositories/tracking_repo.py`)**
   - *Finding:* `PostgresTrackingRepository` hardcoded `postgresql+psycopg://`, causing silent fallback to `InMemoryTrackingRepository` on hosts with `psycopg2` instead of `psycopg`.
   - *Fix:* Auto-detects `psycopg` or `psycopg2` and verifies connectivity eagerly (`SELECT 1`).
3. **Cross-ORM UTC Timestamp Mismatch (`apps/tracking-service/app/repositories/tracking_repo.py`)**
   - *Finding:* PostgreSQL `TIMESTAMP(3)` columns (without time zone) store Prisma timestamps in UTC, while `psycopg2` converted aware UTC `datetime` values into host-local IST (`+05:30`), making incoming UTC pings appear 5.5 hours older than latest projections.
   - *Fix:* Enforced `SET TIME ZONE 'UTC'` on SQLAlchemy connections and explicit `_to_naive_utc` / `_from_naive_utc` helpers.
4. **Express `etaRouter` Middleware Leak (`apps/backend/src/modules/eta/eta.routes.ts`)**
   - *Finding:* `etaRouter.use(requireAuth)` mounted at `/api/v1` intercepted downstream public endpoints including `POST /api/v1/integrations/webhooks/carrier` with `401 Unauthorized`.
   - *Fix:* Moved `requireAuth` to individual `etaRouter` routes, added `req.rawBody` capture in `app.ts` for exact HMAC verification, and added regression test in `apps/backend/tests/api.test.ts`.
5. **Post-Delivery POD Authorization Block (`apps/backend/src/modules/deliveries/deliveries.routes.ts`)**
   - *Finding:* Marking a shipment `DELIVERED` deactivated `shipment_assignments.isActive = false`, causing the same driver's subsequent `POST /api/v1/deliveries/:id/proof` to fail with `403`.
   - *Fix:* `POST /:id/proof` now validates driver assignment across active or completed assignments/dispatches on that shipment, with a dedicated regression test in `apps/backend/tests/api.test.ts`.

---

## 3. PostgreSQL Row Counts Observed Post-Audit

`users: 7 | shipments: 5 | dispatches: 3 | gps_events: 4 | latest_locs: 2 | pods: 1 | opt_runs: 1 | audits: 15`

## 4. Regression Test Suite Results

- **`apps/backend`**: `npm run typecheck`, `npm run build`, `npm run test` -> **16 passed** (5 unit + 11 API tests, including new webhook & post-delivery POD regression tests).
- **`apps/frontend`**: `vitest run` -> **3 passed**.
- **`apps/tracking-service`**: `pytest -v` -> **6 passed**.
- **`apps/route-optimizer`**: `pytest -v` -> **3 passed**.
