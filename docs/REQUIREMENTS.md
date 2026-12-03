# RouteSphere — Requirements Specification

## 1. Overview

RouteSphere is an enterprise-grade logistics, fleet, shipment, dispatch, and real-time delivery tracking platform. It provides an end-to-end operational workflow from shipment creation and route optimization through dispatch assignment, live GPS tracking, ETA prediction, proof-of-delivery capture, notifications, and analytics.

## 2. User Roles & Permissions

| Role | Code | Core Responsibilities |
|---|---|---|
| Fleet Administrator | `FLEET_ADMIN` | Full operational control: users, roles, fleet vehicles, maintenance, drivers, warehouses, shipments, dispatch, analytics, audit logs |
| Dispatcher | `DISPATCHER` | Manage shipments, stops, route optimization, dispatch board, driver/vehicle assignments, live tracking, delay alerts |
| Driver | `DRIVER` | View assigned dispatch orders & stops, update delivery statuses, submit GPS pings, upload Proof of Delivery (POD) & signatures |
| Warehouse Operator | `WAREHOUSE_OPERATOR` | Manage warehouse inventory/zones, record inbound/outbound loading/unloading operations, transition ready-for-dispatch shipments |
| Customer | `CUSTOMER` | Create shipment requests (when enabled), view & track only their own shipments, view ETA & delivery confirmation |

All permissions and resource ownership checks are enforced server-side in Express middleware and service layers.

## 3. Functional Requirements

### 3.1 Identity & Access Management (IAM)
- User registration, login, logout, token refresh with rotation & revocation, forgot/reset password, and `/auth/me`.
- Password hashing via `bcryptjs` / Argon2 (no plaintext secrets).
- JWT access tokens (short-lived) + database-persisted refresh tokens with rotation family tracking.
- Rate limiting on auth endpoints and full audit logging on security-sensitive events.

### 3.2 Shipment & Lifecycle Management
- Full CRUD with pagination, search, status/priority/customer filtering.
- Multi-stop support (`PICKUP`, `WAYPOINT`, `DELIVERY`) with time windows, cargo weight/volume, and items.
- Formal state machine:
  - `CREATED` -> `CONFIRMED` -> `READY_FOR_DISPATCH` -> `ASSIGNED` -> `PICKED_UP` -> `IN_TRANSIT` -> `OUT_FOR_DELIVERY` -> `DELIVERED`
  - Exception/terminal states: `CANCELLED`, `FAILED_DELIVERY`, `RETURNED`
- Immutable `shipment_status_history` recording actor, timestamp, reason, and notes.
- Cancellation business rules (cannot cancel after `DELIVERED` or `CANCELLED`; active dispatches released atomically).

### 3.3 Fleet, Driver & Warehouse Management
- Vehicles: registration, VIN, plate, capacity (kg & cubic meters), status, availability windows, documents, maintenance schedules & service records, assignment history.
- Drivers: license details, status, availability windows, assigned vehicle/dispatch history, performance metrics.
- Warehouses: facility metadata, storage zones, inventory items, inbound/outbound/loading/unloading operations.

### 3.4 Route Planning & Optimization (Python Service)
- Multi-stop sequencing respecting:
  - Vehicle weight & volume capacity constraints
  - Maximum route distance
  - Stop delivery time windows
  - Pickup-before-delivery precedence
  - Driver & vehicle availability
- Nearest-neighbor constructive heuristic with constraint validation + 2-opt local search refinement.
- Explicit reporting of infeasible stops and constraint violations (never silently dropped).

### 3.5 Dispatch & Concurrency Safety
- Transactional dispatch order creation and assignment (`SELECT ... FOR UPDATE` / Prisma serializable/atomic checks).
- Prevents double-booking a driver or vehicle across overlapping active dispatch orders.
- Idempotency key support for dispatch and critical write endpoints.
- BullMQ background worker for delayed shipment detection and notification triggers.

### 3.6 GPS Tracking & ETA Engine (FastAPI Service)
- Ingestion of GPS pings with `event_id`, `vehicle_id`, `driver_id`, `lat`, `lng`, `recorded_at`, `received_at`, `speed_kmh`, `heading`, `accuracy_m`, `source`.
- Validation: coordinate bounds (`-90..90`, `-180..180`), timestamp sanity, unrealistic jump / speed anomaly detection.
- Idempotent deduplication on `event_id`.
- Immutable `gps_events` history; derived `vehicle_latest_locations` projection updated only when `recorded_at` is newer than the current projected `recorded_at` (with tie-breaking).
- ETA prediction using remaining haversine/route distance, estimated travel speed, stop sequence dwell times, delivery window bounds, and explicit simulation/historical delay factors.
- Built-in GPS simulator supporting normal movement, delayed events, duplicates, out-of-order events, invalid coordinates, and signal dropouts.

### 3.7 Delivery & Proof of Delivery (POD)
- Driver status updates (`PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `FAILED_DELIVERY`).
- Proof of delivery with recipient name, notes, photo/attachment metadata, and digital signature data, plus failed-delivery reason codes.

### 3.8 Notifications, Integrations & Analytics
- In-app notifications (`GET /notifications`, `PATCH /notifications/:id/read`) + notification templates and delivery logs.
- Explicit sandbox/mock integration adapters for Maps/Geocoding, Email/SMS notifications, and Shipping Labels with timeouts, exponential-backoff retries, circuit-breaker protection, webhook signature verification, and `integration_logs`.
- Analytics endpoints for executive dashboard KPIs, shipments, fleet utilization, delivery performance, and driver performance.

## 4. Non-Functional Requirements

- **Security:** Helmet headers, strict CORS, Zod request validation, SQL injection protection via Prisma parameterized queries, correlation IDs (`X-Request-ID`), no sensitive credentials or raw tokens in logs.
- **Reliability:** Graceful shutdown, `/health` & `/ready` probes, BullMQ dead-letter / `background_job_failures` tracking, PostgreSQL backup/restore scripts.
- **Containerization & CI/CD:** Dockerfiles for every service, `docker-compose.yml`, GitHub Actions CI & CD workflows.
- **Testing:** Unit, integration, and E2E tests across frontend (Vitest + RTL + Playwright), backend (Vitest + Supertest), and Python (pytest + HTTPX), covering all 12 critical failure scenarios.
