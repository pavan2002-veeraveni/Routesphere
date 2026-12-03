# RouteSphere — System Design

## 1. Architectural Overview

RouteSphere uses a modular service-oriented monorepo architecture where **Express.js + PostgreSQL** is the authoritative core business system of record, **FastAPI** handles high-throughput GPS telemetry processing and ETA projection, **Python Route Optimizer** computes constrained vehicle routes, **Redis + BullMQ** powers asynchronous jobs and rate limiting, and **Next.js App Router** provides the role-based operational interface.

```mermaid
flowchart TB
    User["Users (Admin, Dispatcher, Driver, Warehouse, Customer)"] --> Nginx["Nginx Reverse Proxy (:80 / :443)"]
    Nginx --> Frontend["Next.js App Router (:3000)"]
    Nginx --> Backend["Express Core API (:4000)"]
    Frontend -->|REST / HTTPS + JWT| Backend

    Backend -->|Prisma ORM| Postgres[("PostgreSQL 16 (:5432)")]
    Backend -->|Queues / Cache / Rate Limit| Redis[("Redis 7 (:6379)")]
    Workers["BullMQ Background Workers"] -->|Consume Jobs| Redis
    Workers -->|Persist Results & Logs| Postgres

    Backend -->|HTTP/JSON Contract| Tracking["FastAPI Tracking Service (:8001)"]
    Backend -->|HTTP/JSON Contract| Optimizer["Python Route Optimizer (:8002)"]
    Tracking -->|Read/Write GPS & Projections| Postgres
    Tracking -->|Cache Latest / PubSub| Redis

    Backend -->|Timeout + Retry + Circuit Breaker| Integrations["Integration Adapters (Maps, Notifications, Labels - Sandbox/Mock)"]
```

## 2. Service Responsibilities & Data Ownership

| Service | Tech Stack | Owns | Does NOT Own |
|---|---|---|---|
| **Frontend** (`apps/frontend`) | Next.js 15 App Router, React, TS, Tailwind, TanStack Query, Leaflet, Recharts | UI state, client validation, map/chart visualization | Authoritative business logic or RBAC enforcement |
| **Core Backend** (`apps/backend`) | Node.js, Express, TS, Prisma, Zod, BullMQ | IAM/RBAC, shipments, fleet, drivers, warehouses, dispatch, routes, POD, notifications, audit logs, integrations | Raw GPS geometry math or VRP local search |
| **Tracking Service** (`apps/tracking-service`) | Python 3, FastAPI, Pydantic, NumPy, HTTPX | GPS ingestion validation, deduplication checks, out-of-order latest-position projection, ETA computation, GPS simulator, fleet telemetry summary | Shipments, users, or dispatch state machines |
| **Route Optimizer** (`apps/route-optimizer`) | Python 3, FastAPI, Pydantic, NumPy | Capacitated time-windowed nearest-neighbor + 2-opt sequencing, distance/duration matrix, feasibility reporting | Vehicle/driver persistence or dispatch locking |
| **Workers** (`apps/backend/src/workers`) | BullMQ + Redis | Async GPS forwarding, delayed shipment detection, ETA recalculation, notification delivery, dead-letter tracking | Direct user requests |

### Authoritative Data Rules

1. **PostgreSQL** is the single authoritative system of record.
2. **Redis** is strictly ephemeral/operational (job queues, cache, rate-limit counters, temporary state) and never replaces PostgreSQL tables.
3. **GPS Event Immutability:** Every accepted GPS ping is appended to `gps_events` (deduplicated by `event_id`). `vehicle_latest_locations` is a derived projection updated **only** when `incoming.recorded_at > current.recorded_at` (or equal `recorded_at` with lexicographically greater `event_id` as deterministic tie-breaker).
4. **Cross-Service Contracts:** Defined in `packages/api-contracts` and validated with Zod (TypeScript) and Pydantic v2 (Python).

## 3. Service Communication & Data Flow

```mermaid
sequenceDiagram
    participant Driver as Driver / GPS Simulator
    participant API as Express Core API
    participant Track as FastAPI Tracking Service
    participant DB as PostgreSQL
    participant Queue as Redis / BullMQ

    Driver->>API: POST /api/v1/tracking/events (eventId, vehicleId, lat, lng, recordedAt)
    API->>API: Authenticate & Authorize (DRIVER / DISPATCHER / FLEET_ADMIN)
    API->>Track: POST /internal/v1/tracking/ingest
    Track->>Track: Validate bounds, timestamps, speed/jump anomaly
    Track->>DB: Check event_id uniqueness & insert gps_events
    alt Newest recorded_at for vehicle
        Track->>DB: Upsert vehicle_latest_locations
    else Out-of-order / stale ping
        Track->>Track: Mark stale_projection_skipped=true (history preserved!)
    end
    Track-->>API: { status, deduplicated, projectionUpdated, anomalyFlags }
    API->>Queue: Enqueue ETA recalculation job
    API-->>Driver: 201 Created / 200 OK (idempotent)
```

## 4. Resilience, Security & Observability

- **Timeouts & Circuit Breakers:** Express calls to `tracking-service`, `route-optimizer`, and external integration adapters use explicit timeouts (`3000ms`–`8000ms`), exponential backoff retries for idempotent calls, and a circuit breaker state machine (`CLOSED` -> `OPEN` -> `HALF_OPEN`).
- **Idempotency:** Critical mutations (`POST /dispatch/:id/assign`, `POST /tracking/events`, webhooks) support `Idempotency-Key` headers backed by `idempotency_keys` in PostgreSQL.
- **Security:** `helmet`, strict CORS allowlist, Zod validation on `body`/`query`/`params`, rate limiting (`express-rate-limit`), JWT access + rotating DB refresh tokens, server-side RBAC + resource ownership checks, and `X-Request-ID` correlation logging with sensitive fields redacted.
- **Health Checks:** Every service exposes `/health` (liveness) and `/ready` (dependency readiness).
