# RouteSphere — Codebase Reference

## Repository Structure

```text
routesphere/
├── apps/
│   ├── frontend/                 # Next.js 15 App Router UI (:3000)
│   │   ├── src/app/              # App Router pages (/, /login, /shipments, /dispatch, /routes, /tracking, /deliveries, /fleet, /drivers, /warehouses, /maintenance, /notifications, /analytics, /settings)
│   │   ├── src/components/       # Reusable UI primitives, DashboardShell, LiveFleetMap
│   │   ├── src/lib/              # Typed Axios apiClient with JWT refresh interceptor
│   │   ├── src/providers/        # AuthProvider, QueryProvider + ToastProvider
│   │   └── tests/                # Vitest + RTL unit tests and Playwright E2E specs
│   ├── backend/                  # Express Core API (:4000) + BullMQ Workers
│   │   ├── prisma/               # schema.prisma, migrations/0001_init/migration.sql, seed.ts
│   │   ├── src/config/           # env.ts, logger.ts, prisma.ts, redis.ts, swagger.ts
│   │   ├── src/middleware/       # auth, validate, idempotency, rateLimit, correlationId, errorHandler
│   │   ├── src/modules/          # auth, users, shipments, fleet, drivers, warehouses, routes, dispatch, tracking, eta, deliveries, maintenance, notifications, analytics, integrations, audit, system
│   │   ├── src/shared/           # errors.ts, circuitBreaker.ts, httpClient.ts
│   │   ├── src/workers/          # BullMQ queues & runner (delayed-shipment-detection, notification-delivery)
│   │   └── tests/                # Vitest + Supertest unit and API integration tests
│   ├── tracking-service/         # Python FastAPI GPS & ETA service (:8001)
│   │   ├── app/api/              # FastAPI endpoints under /internal/v1
│   │   ├── app/repositories/     # InMemoryTrackingRepository & PostgresTrackingRepository
│   │   ├── app/services/         # GpsProcessor, ETA engine, GPS Simulator
│   │   └── tests/                # pytest + FastAPI TestClient suites
│   └── route-optimizer/          # Python FastAPI Route Optimizer (:8002)
│       ├── app/algorithms/       # Precedence-aware Nearest-Neighbor + 2-opt solver
│       ├── app/schemas/          # Pydantic request/response contracts
│       └── tests/                # pytest correctness & constraint tests
├── packages/
│   ├── shared-types/             # Shared TypeScript enums, transition rules, interfaces
│   ├── api-contracts/            # Shared Zod validation schemas
│   └── shared-config/            # Shared operational constants
├── infrastructure/
│   ├── nginx/nginx.conf          # Reverse proxy routing /api/* -> backend, /* -> frontend
│   ├── monitoring/prometheus.yml # Prometheus scrape config
│   └── scripts/                  # backup-db.sh & restore-db.sh
├── docs/                         # Architecture, DB, Security, Testing, API & Assessment docs
├── postman/                      # RouteSphere.postman_collection.json
├── .github/workflows/            # ci.yml & cd.yml
└── docker-compose.yml            # Full multi-container stack
```
