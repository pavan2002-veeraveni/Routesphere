# RouteSphere — Complete Project Guide

**Logistics, Fleet, Shipment, Dispatch & Real-Time Delivery Tracking Platform**

- **Repository:** `https://github.com/pavan2002-veeraveni/Routesphere.git`
- **Live Cloud Deployment:** `https://routesphere-chi.vercel.app` (Vercel Services + Neon Postgres `routesphere-db`)
- **Latest Evaluation Score:** `1,458 / 1,500` (`97.2%` across 15 technical assessments; see `docs/FINAL_EVALUATION_REPORT.md`)

---

## 1. Executive Summary & Platform Purpose

**RouteSphere** is an end-to-end logistics, transportation, and fleet management platform built as a multi-service monorepo. It manages the complete operational lifecycle of freight movement:

1. **Order & Shipment Creation** — Customers, dispatchers, and fleet administrators create shipments with item weights, volumes, origin/destination coordinates, multi-stop sequences (`PICKUP`, `WAYPOINT`, `DELIVERY`), and SLA time windows.
2. **Warehouse Staging & Inventory** — Warehouse operators manage warehouse zones, inventory units, inbound/outbound staging, loading, and unloading operations.
3. **Capacitated Route Planning & Optimization** — Dispatchers construct routes and invoke an independent Python FastAPI VRP solver (`route-optimizer`) that optimizes stop sequences while enforcing vehicle weight/volume capacities, pickup-before-delivery precedence, and time windows.
4. **Concurrency-Safe Dispatch Assignment** — Dispatchers assign drivers and vehicles inside PostgreSQL transactions using row-level locking (`SELECT ... FOR UPDATE`) and idempotency keys to prevent double-booking overlapping schedules.
5. **Real-Time GPS Telemetry & ETA Forecasting** — Drivers and simulated GPS feeds stream telemetry through the Express Core API into an independent Python FastAPI telemetry engine (`tracking-service`), which validates coordinates, filters implausible speed/jump anomalies, deduplicates `eventId`, preserves out-of-order history without regressing latest positions, and recalculates predicted ETAs.
6. **Delivery Confirmation & Proof of Delivery (POD)** — Drivers advance delivery state milestones and capture recipient signatures, delivery notes, geolocation, and binary POD photo/PDF attachments.
7. **Fleet Maintenance, Analytics & Integrations** — Fleet admins schedule vehicle maintenance (preventing vehicle assignment while in service), monitor operational dashboards and charts, audit immutable system events, and integrate with maps/notification/label adapters and HMAC-verified carrier webhooks.

---

## 2. Technology Stack

| Layer | Technologies | Responsibility |
|---|---|---|
| **Frontend** (`apps/frontend`) | Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, TanStack Query, React Hook Form + Zod, Recharts, Leaflet, Axios | Role-based dashboards, interactive forms, live fleet maps, analytics charts, JWT refresh rotation |
| **Core Backend** (`apps/backend`) | Node.js, Express 4, TypeScript, Prisma ORM (`@prisma/client` / `prisma` v6), Zod, Pino, Helmet, Swagger UI (`swagger-ui-express`), OpenAPI 3.0.3 | Primary business API (`/api/v1/*`), IAM/RBAC, state machine enforcement, transactional dispatch locking, Swagger docs, audit logging |
| **Tracking & ETA Microservice** (`apps/tracking-service`) | Python 3, FastAPI, Pydantic, NumPy, HTTPX, SQLAlchemy, `psycopg`, Redis | GPS coordinate/speed/jump validation, `event_id` deduplication, monotonic latest-location projection, ETA calculation, 6-scenario GPS simulator |
| **Route Optimizer Microservice** (`apps/route-optimizer`) | Python 3, FastAPI, Pydantic, NumPy | Precedence-aware Nearest-Neighbor + 2-opt route solver with capacity, distance, and time-window constraint reporting |
| **Shared Packages** (`packages/*`) | TypeScript, Zod | `@routesphere/shared-types`, `@routesphere/api-contracts`, `@routesphere/shared-config` |
| **Data & Queueing** | PostgreSQL (`postgres:16-alpine` local / Neon Postgres cloud), Redis (`redis:7-alpine`), BullMQ | PostgreSQL is the sole authoritative system of record (`41` Prisma models); Redis + BullMQ handle async ETA, delay-detection, and notification workers |
| **Infrastructure & CI/CD** | Docker, Docker Compose, Nginx HTTP/TLS (`1.27-alpine`), Prometheus, GitHub Actions (`ci.yml`, `cd.yml`), Vercel Services (`vercel.json`), Postman | Container orchestration, TLS termination, monitoring config, automated testing, live cloud deployment |

---

## 3. Monorepo Structure

```text
routesphere/
├── apps/
│   ├── frontend/                     # Next.js 15 App Router web application (:3000)
│   │   ├── src/app/                  # 22 App Router routes + error/not-found boundaries
│   │   ├── src/components/           # DashboardShell, LiveFleetMap (Leaflet), UI primitives
│   │   ├── src/lib/                  # Typed Axios apiClient with refresh rotation interceptor
│   │   ├── src/providers/            # AuthProvider, QueryProvider, ToastProvider
│   │   └── tests/                    # Vitest + RTL tests (`ui.test.tsx`) & Playwright E2E (`e2e/workflow.spec.ts`)
│   ├── backend/                      # Express.js Core API (:4000) + BullMQ Workers
│   │   ├── prisma/                   # schema.prisma (41 models), migrations/0001_init, seed.ts
│   │   ├── src/config/               # env.ts, logger.ts, prisma.ts, redis.ts, swagger.ts
│   │   ├── src/middleware/           # auth, validate, idempotency, rateLimit, correlationId, errorHandler
│   │   ├── src/modules/              # 17 domain API modules
│   │   ├── src/shared/               # errors.ts, circuitBreaker.ts, httpClient.ts
│   │   ├── src/workers/              # BullMQ queues & runner.ts worker process
│   │   └── tests/                    # Vitest + Supertest (`unit.test.ts`, `api.test.ts`)
│   ├── tracking-service/             # Python FastAPI Tracking & ETA service (:8001)
│   │   ├── app/api/                  # Internal HTTP endpoints (`/internal/v1/...`)
│   │   ├── app/core/                 # Environment configuration (`config.py`)
│   │   ├── app/repositories/         # `PostgresTrackingRepository` & `InMemoryTrackingRepository`
│   │   ├── app/services/             # GPS processor, ETA calculator, scenario simulator
│   │   └── tests/                    # pytest + TestClient suite (`test_tracking.py`)
│   └── route-optimizer/              # Python FastAPI Route Optimization service (:8002)
│       ├── app/algorithms/           # Precedence-aware Nearest-Neighbor + 2-opt (`vrp_solver.py`)
│       ├── app/schemas/              # Pydantic models (`optimizer.py`)
│       └── tests/                    # pytest suite (`test_optimizer.py`)
├── packages/
│   ├── shared-types/                 # Shared TypeScript enums & shipment state transition types
│   ├── api-contracts/                # Shared Zod schemas (pagination, GPS events, auth, dispatch)
│   └── shared-config/                # Shared operational constants
├── infrastructure/
│   ├── nginx/                        # `nginx.conf` (HTTP proxy) & `nginx.tls.conf` (HTTPS TLSv1.2/1.3 + HSTS)
│   ├── monitoring/                   # `prometheus.yml` scrape config
│   └── scripts/                      # `backup-db.sh` & `restore-db.sh` (`pg_dump` / `psql`)
├── docs/                             # Architecture, DB, Security, Testing, API, Screenshots & Reports
├── postman/                          # `RouteSphere.postman_collection.json` (9-folder API collection)
├── .github/workflows/                # `ci.yml` & `cd.yml`
├── docker-compose.yml                # 8-service local/staging container stack
└── vercel.json                       # Vercel Services configuration (`frontend`, `backend`, Python services)
```

---

## 4. System Architecture & Service Boundaries

RouteSphere enforces clean boundaries between presentation, business transactions, spatial/telemetry computation, and asynchronous execution:

```mermaid
flowchart TB
    Clients["Browser / API Clients"] --> Edge["Vercel Services Router / Nginx Reverse Proxy"]
    Edge -->|"/*"| Frontend["Next.js 15 App Router (:3000)"]
    Edge -->|"/api/v1/*"| Backend["Express Core API (:4000)"]

    Frontend -->|"REST JSON + Cookies / Bearer JWT"| Backend
    Backend -->|"Prisma ORM"| Postgres[("PostgreSQL 16 / Neon DB (41 Tables)")]
    Backend -->|"Optional Cache & BullMQ Queues"| Redis[("Redis 7 (:6379)")]
    Workers["BullMQ Worker (`runner.ts`)"] -->|Consume Queues| Redis
    Workers -->|Persist Alerts & Failures| Postgres

    Backend -->|"HTTP JSON + Circuit Breaker + Retries"| Tracking["FastAPI Tracking Service (:8001)"]
    Backend -->|"HTTP JSON + Circuit Breaker + Retries"| Optimizer["FastAPI Route Optimizer (:8002)"]
    Tracking -->|"SQLAlchemy / psycopg"| Postgres
    Tracking -.->|"Optional PubSub/Cache"| Redis
```

### Data Ownership Rules
1. **Single Authoritative System of Record:** **PostgreSQL** owns all business entities, RBAC identities, dispatch orders, append-only `gps_events`, derived `vehicle_latest_locations`, ETAs, proofs of delivery, audit logs, and failed job records.
2. **Ephemeral Operations Store:** **Redis** stores strictly transient BullMQ job queues and counters. When running on serverless runtimes without Redis, the Express API degrades gracefully (reporting `redis: "down"` non-fatally in `/api/v1/ready` while keeping all synchronous HTTP and PostgreSQL workflows operational).
3. **Immutable Telemetry + Monotonic Projection:** `gps_events` is append-only and unique on `eventId`. `vehicle_latest_locations` updates **only** when `incoming.recordedAt > current.recordedAt` (with lexicographical `eventId` tie-breaking), ensuring stale or out-of-order network packets never regress a vehicle's current map position.

---

## 5. Database Design (`apps/backend/prisma/schema.prisma`)

The relational database is defined in Prisma (`provider = "postgresql"`, initial migration `0001_init`) across **41 models** grouped by domain:

| Domain | Models |
|---|---|
| **Identity & Access** | `Role`, `Permission`, `RolePermission`, `User`, `UserSession`, `RefreshToken` |
| **Fleet & Vehicles** | `Vehicle`, `VehicleDocument`, `VehicleMaintenance`, `VehicleAvailability` |
| **Drivers** | `Driver`, `DriverDocument`, `DriverAvailability`, `DriverAssignment` |
| **Warehouses** | `Warehouse`, `WarehouseZone`, `WarehouseInventory`, `WarehouseOperation` |
| **Shipments** | `Shipment`, `ShipmentItem`, `ShipmentStop`, `ShipmentStatusHistory`, `ShipmentAssignment` |
| **Routing & Dispatch** | `Route`, `RouteStop`, `RouteOptimizationRun`, `DispatchOrder` |
| **Tracking & ETA** | `GpsEvent`, `VehicleLatestLocation`, `ShipmentTrackingEvent`, `EtaPrediction` |
| **Proof of Delivery** | `DeliveryProof`, `DeliverySignature`, `DeliveryAttachment` |
| **Notifications & System** | `NotificationTemplate`, `Notification`, `NotificationDeliveryLog`, `AuditLog`, `IntegrationLog`, `IdempotencyKey`, `BackgroundJobFailure` |

### Key Database Guarantees
- **Concurrency Safety:** `POST /api/v1/dispatch/:id/assign` locks driver/vehicle/dispatch rows inside `prisma.$transaction` using `SELECT ... FOR UPDATE`, checks overlapping `ASSIGNED`/`ACTIVE` windows and vehicle payload capacity, and returns `409 CONFLICT` on contention.
- **Soft Deletion:** Master operational entities (`User`, `Vehicle`, `Driver`, `Warehouse`, `Shipment`) preserve referential audit history via `deletedAt`.
- **Seed Data (`prisma/seed.ts`):** Idempotently seeds roles, permissions, 5 user accounts, 3 vehicles, 2 drivers, 2 warehouses, 3 shipments, 1 active route, initial GPS/ETA telemetry, maintenance, and notifications.

---

## 6. Core Backend API (`apps/backend`)

All public REST APIs live under `/api/v1` with centralized correlation IDs (`X-Request-ID`), Zod request validation (`params`, `query`, `body`), structured JSON error responses (`{ error: { code, message, details, requestId } }`), and interactive Swagger docs at `/api/v1/docs` (`/api/v1/openapi.json`).

### Backend Domain Modules (`apps/backend/src/modules/`)
1. `system` — `GET /health` (process liveness) & `GET /ready` (live checks against PostgreSQL, Redis, `tracking-service`, and `route-optimizer`)
2. `auth` — `POST /register`, `/login`, `/refresh`, `/logout`, `/forgot-password`, `/reset-password`, `GET /me`
3. `users` — Admin user creation, role assignment, activation, and soft deletion
4. `shipments` — Shipment creation, filtering/pagination, state transitions (`ShipmentStatus`), status history, tracking feed
5. `fleet` — Vehicle registry, status lifecycle (`AVAILABLE`, `IN_USE`, `MAINTENANCE`, `RETIRED`), maintenance links
6. `drivers` — Driver profiles, licensing metadata, availability status (`AVAILABLE`, `ON_DUTY`, `OFF_DUTY`, `SUSPENDED`), assignments
7. `warehouses` — Warehouse locations, zones, inventory units, inbound/outbound/loading dock operations
8. `routes` — Multi-stop route CRUD, `POST /routes/optimize`, `POST /routes/:id/recalculate`
9. `dispatch` — Dispatch creation, `Idempotency-Key` protected `POST /dispatch/:id/assign`, cancellation
10. `tracking` — `POST /tracking/events`, `GET /tracking/vehicles/:id/latest`, `GET /tracking/vehicles/:id/history`, `GET /tracking/shipments/:id`, `POST /tracking/simulator/run`
11. `eta` — `GET /shipments/:id/eta`, `POST /eta/recalculate`
12. `deliveries` — `POST /deliveries/:id/status`, `POST /deliveries/:id/proof`, `POST /deliveries/:id/proof/upload` (PNG/JPEG/WEBP/PDF up to 5 MB), `GET /deliveries/:id/proof`, `GET /deliveries/attachments/:fileName`
13. `maintenance` — Service scheduling, status updates, and automatic vehicle availability updates
14. `notifications` — User notification inbox & read-status tracking
15. `analytics` — Operational aggregates (`/analytics/dashboard`, `/shipments`, `/fleet`, `/deliveries`, `/drivers`)
16. `integrations` — Adapter status (`GET /integrations/status`), logs (`GET /integrations/logs`), geocoding, shipping label metadata, and HMAC-verified carrier webhook receiver (`POST /integrations/webhooks/carrier`)
17. `audit` — Immutable system action audit trail (`audit_logs`)

### Inter-Service Resilience & Background Workers
- `shared/circuitBreaker.ts` + `shared/httpClient.ts`: Wraps downstream HTTP calls (`TRACKING_SERVICE_URL`, `ROUTE_OPTIMIZER_URL`, and external providers) with explicit timeouts (`SERVICE_REQUEST_TIMEOUT_MS`), retries, and circuit breaker open/half-open protection. Outages return `503 SERVICE_UNAVAILABLE` cleanly and record failed tracking ingest attempts in `background_job_failures`.
- `workers/queues.ts` & `workers/runner.ts`: Defines 3 BullMQ queues (`delayed-shipment-detection`, `eta-recalculation`, `notification-delivery`) with exponential retry backoff and dead-letter logging into `background_job_failures`.

---

## 7. Python FastAPI Microservices

### A. Tracking & ETA Service (`apps/tracking-service`)
- **Validation & Deduplication:** Rejects out-of-range coordinates (`|lat| > 90`, `|lng| > 180`), detects unrealistic implied velocities/instant jumps (`UNREALISTIC_JUMP`), and deduplicates repeat `event_id` submissions cleanly.
- **Monotonic State Projection:** Uses `PostgresTrackingRepository` (using `psycopg`/`SQLAlchemy` while preserving SSL query parameters such as `sslmode=require` for Neon/cloud Postgres) with `InMemoryTrackingRepository` for unit tests and local fallback.
- **ETA Engine & Simulator:** Computes Haversine distance with road circuity factor (`1.22`), dwell minutes across remaining stops, delay status vs SLA, and a 6-scenario GPS simulator (`/internal/v1/simulator/run`).

### B. Route Optimization Service (`apps/route-optimizer`)
- **Solver (`app/algorithms/vrp_solver.py`):** Evaluates vehicle & driver availability, cumulative weight/volume payload capacity (`maxWeightKg`, `maxVolumeM3`), distance limits (`maxDistanceKm`), time windows, and pickup-before-delivery stop precedence (`paired_pickup_stop_id`).
- **Two-Stage Heuristic:** Builds a precedence-respecting Nearest-Neighbor tour followed by feasible 2-opt local swaps. Never silently drops infeasible stops—explicitly marks `feasible: false` and emits structured `constraint_violations`.

---

## 8. Frontend Architecture (`apps/frontend`)

Built with **Next.js 15 App Router** across **22 compiled routes**:
- **Public & Auth Flows:** `/`, `/login`, `/register`, `/forgot-password`, `/reset-password`
- **Operations & Fleet Views:** `/shipments`, `/shipments/new`, `/shipments/[id]`, `/dispatch`, `/routes`, `/tracking` (with interactive **Leaflet** `LiveFleetMap`), `/deliveries` (with POD signature & file attachment upload), `/fleet`, `/drivers`, `/warehouses`, `/maintenance`, `/notifications`, `/analytics` (**Recharts**), `/users` (admin RBAC), `/settings`
- **Reliability Boundaries:** Global `error.tsx` and `not-found.tsx`, `AuthProvider` context with automatic Bearer/cookie token refresh via `src/lib/apiClient.ts` (`withCredentials: true`), plus `QueryProvider` and `ToastProvider`.

---

## 9. Security Model (`docs/SECURITY.md`)

1. **Authentication:** `bcryptjs` password hashing, short-lived JWT access tokens (`15m`), `HttpOnly; SameSite=Lax` cookie support + Bearer auth, and SHA-256 hashed refresh tokens in `refresh_tokens` with `familyId` reuse detection (reusing a revoked token revokes the entire token family).
2. **Server-Side RBAC & Ownership:** Five roles (`FLEET_ADMIN`, `DISPATCHER`, `DRIVER`, `WAREHOUSE_OPERATOR`, `CUSTOMER`) enforced on Express routes and service queries:
   - `CUSTOMER` can only access their own shipments (`customerId === req.user.id`).
   - `DRIVER` can only update assigned deliveries and ingest GPS pings for vehicles in active/assigned `DispatchOrder`s.
3. **API Hardening:** `helmet()`, strict `CORS_ORIGIN` + Vercel origin allowlisting, rate limiting (global `300 req/min` + auth limiter `30 req/15m`), constant-time HMAC-SHA256 webhook signature verification (`crypto.timingSafeEqual` on raw request body), Pino log redaction for credentials/tokens, and `EXPOSE_SANDBOX_RESET_TOKEN=false` default in production.

---

## 10. Local Setup, Containers & Production Deployment

### A. Docker Compose Stack (`docker-compose.yml`)
Runs all 8 containers locally or in staging: `postgres` (`5432`), `redis` (`6379`), `tracking-service` (`8001`), `route-optimizer` (`8002`), `backend` (`4000`), `worker`, `frontend` (`3000`), and `nginx` (`80`, or TLSv1.2/1.3 on `443` via `infrastructure/nginx/nginx.tls.conf`):

```bash
cp .env.example .env
docker compose up --build -d
docker compose exec backend npm --workspace=apps/backend run prisma:migrate
docker compose exec backend npm --workspace=apps/backend run prisma:seed
```

Database backup and restore scripts live in `infrastructure/scripts/backup-db.sh` and `infrastructure/scripts/restore-db.sh`, and Prometheus scrape targets are configured in `infrastructure/monitoring/prometheus.yml`.

### B. Vercel Services Production Deployment (`vercel.json`)
Deployed live at **`https://routesphere-chi.vercel.app`** via Vercel Services (Beta) connected to GitHub (`main`):
- `frontend` (`apps/frontend`, framework `nextjs`, `NEXT_PUBLIC_API_URL=/api/v1`)
- `backend` (`apps/backend`, framework `express`, entrypoint `src/server.ts`, private service bindings for `TRACKING_SERVICE_URL` and `ROUTE_OPTIMIZER_URL`)
- `tracking-service` (`apps/tracking-service`, framework `fastapi`, entrypoint `app/main.py`, private — no public ingress)
- `route-optimizer` (`apps/route-optimizer`, framework `fastapi`, entrypoint `app/main.py`, private — no public ingress)
- Managed **Neon Postgres** (`routesphere-db`) provisioned via Vercel Marketplace with migrations and seed data applied.

### Demo Accounts (`Password123!`)

| Role | Email |
|---|---|
| `FLEET_ADMIN` | `admin@routesphere.local` |
| `DISPATCHER` | `dispatcher@routesphere.local` |
| `DRIVER` | `driver1@routesphere.local` |
| `WAREHOUSE_OPERATOR` | `warehouse@routesphere.local` |
| `CUSTOMER` | `customer@routesphere.local` |

---

## 11. Testing, CI/CD & Verified Results

- **Workspace Typecheck:** `npm run typecheck` — passed across all 5 packages/apps.
- **Backend Unit & API Tests (`apps/backend`):** `npm --workspace=apps/backend run test` — **19/19 passed** (`unit.test.ts` + `api.test.ts`, Vitest + Supertest).
- **Frontend Tests (`apps/frontend`):** `npm --workspace=apps/frontend run test` — **5/5 passed** (`tests/ui.test.tsx`, Vitest + RTL) + Playwright E2E spec (`tests/e2e/workflow.spec.ts`).
- **Tracking Service (`apps/tracking-service`):** `python -m pytest apps/tracking-service/tests` — **7/7 passed**.
- **Route Optimizer (`apps/route-optimizer`):** `python -m pytest apps/route-optimizer/tests` — **4/4 passed**.
- **GitHub Actions CI/CD:** `.github/workflows/ci.yml` (`node-monorepo`, `python-services`, `security-audit`) and `.github/workflows/cd.yml` (`docker compose build` + live full-stack smoke test + Nginx TLS `:8443` + `promtool` validation).

### Known Operational Scope & Honest Disclosures
1. **External Vendor Adapters:** Maps/Geocoding, Email/SMS Notifications, and Shipping Label adapters operate in explicit `mock` mode with circuit breakers and `integration_logs` until commercial provider API keys are configured.
2. **Serverless Redis & POD File Storage:** On the live Vercel Hobby deployment, Redis is intentionally unprovisioned (`"redis": "down"` non-fatally in `/api/v1/ready`) and POD attachment uploads write to ephemeral `/tmp/routesphere-uploads/pod`; for persistent serverless file storage and async workers outside Docker Compose, add Vercel Blob (`@vercel/blob`) and Upstash Redis.
