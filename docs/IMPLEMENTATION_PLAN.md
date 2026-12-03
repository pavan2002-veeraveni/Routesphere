# RouteSphere — Implementation Plan

## 1. Execution Roadmap

### Phase A: Repository Initialization & Core Infrastructure
- Initialize local Git repository in `Routesphere/` (`main` branch), `.gitignore`, `.env.example`, root `package.json` workspaces.
- Create shared packages: `packages/shared-types`, `packages/api-contracts`, `packages/shared-config`.
- Create `infrastructure/` (Nginx reverse proxy config, Prometheus/health monitoring configs, DB backup/restore scripts).

### Phase B: Database & Prisma Layer (`apps/backend/prisma`)
- Define complete normalized PostgreSQL schema (`schema.prisma`) covering all 36 entities across IAM, Shipments, Fleet, Drivers, Warehouses, Routing/Dispatch, Tracking/ETA, Delivery/POD, Notifications, and System logs.
- Generate SQL migration(s) and comprehensive synthetic `seed.ts` (users for all 5 roles, vehicles, drivers, warehouses, zones, inventory, shipments, stops, routes, dispatch orders, historical GPS pings, maintenance records, notifications).

### Phase C: Express Core API & BullMQ Workers (`apps/backend`)
- Middleware: correlation ID, Helmet, CORS, rate limiter, Zod validator, auth JWT + refresh rotation, RBAC + resource ownership guards, error handler, structured logger (redacting secrets/tokens/raw sensitive PII).
- Modules under `/api/v1/`:
  - `auth` (`/register`, `/login`, `/refresh`, `/logout`, `/forgot-password`, `/reset-password`, `/me`)
  - `users`, `shipments` (state machine + history + tracking), `fleet` (vehicles + maintenance), `drivers` (profiles + assignments), `warehouses` (zones + inventory + operations), `routes` (create + optimize proxy + recalculate), `dispatch` (transactional assignment + conflict prevention + cancel), `tracking` (ingest proxy + latest + history), `eta` (read + recalculate), `deliveries` (status + POD + signature + attachments), `maintenance`, `notifications`, `analytics`, `integrations` (Maps, Notifications, Labels adapters with timeout/retry/circuit breaker + webhook signature verification), `audit`, `system` (`/health`, `/ready`, `/api-docs` OpenAPI/Swagger).
- BullMQ workers + graceful fallback queue runner when Redis is absent in local unit tests: delayed shipment detector, ETA recalculator, notification dispatcher, failed-job recorder (`background_job_failures`).

### Phase D: Python Microservices (`apps/tracking-service` & `apps/route-optimizer`)
- **Tracking Service (FastAPI, port 8001):**
  - `POST /internal/v1/tracking/ingest` (validation, deduplication, anomaly detection, out-of-order latest projection, immutable history).
  - `GET /internal/v1/tracking/vehicles/{id}/latest`, `GET /internal/v1/tracking/vehicles/{id}/history`, `GET /internal/v1/tracking/shipments/{id}`.
  - `POST /internal/v1/eta/calculate`, `GET /internal/v1/fleet/summary`.
  - Built-in GPS simulator script/endpoint supporting normal movement, delayed events, duplicates, out-of-order events, invalid coordinates, and dropouts.
- **Route Optimizer (FastAPI, port 8002):**
  - `POST /internal/v1/routes/optimize` with capacitated time-windowed nearest-neighbor + 2-opt local search, pickup-delivery precedence, vehicle availability checks, explicit infeasible stop & constraint violation reporting, complexity & limitation metadata.

### Phase E: Next.js Frontend (`apps/frontend`)
- App Router architecture with Tailwind CSS, reusable UI primitives (Shadcn-style components), TanStack Query, React Hook Form + Zod, Recharts, Leaflet (dynamic client-only map), Axios typed API client with automatic token refresh.
- Full role-aware dashboard shell (sidebar, topbar search, notifications popover, profile menu, breadcrumbs, mobile drawer) and all 13 screens:
  - Auth (Login, Register, Forgot/Reset Password)
  - Main Dashboard (KPI cards, Recharts trends, Leaflet live map, activity feed)
  - Shipments (list, filter/search, create wizard with stops & items, detail timeline, cancel)
  - Fleet & Maintenance (vehicles, availability, service records, assignment history)
  - Drivers (directory, profile, availability, assignments, performance)
  - Warehouses (directory, zones, inventory, inbound/outbound operations)
  - Routes (route builder, Leaflet visualization, Python optimization trigger, constraint alerts)
  - Dispatch Board (conflict-safe driver/vehicle assignment, status management)
  - Live Tracking & GPS Simulator controls (real-time map markers, ETA, stale/delay alerts, tracking history)
  - Delivery & POD (driver task view, status updates, signature canvas, POD submission, failed delivery reasons)
  - Notifications & Analytics (in-app notifications, Recharts analytics + CSV export)

### Phase F: Containerization, CI/CD, Testing & Evidence
- Dockerfiles for all 4 apps + `docker-compose.yml` (Postgres, Redis, backend, worker, tracking-service, route-optimizer, frontend, nginx).
- GitHub Actions `.github/workflows/ci.yml` and `.github/workflows/cd.yml`.
- Comprehensive test suites:
  - Python `pytest` + `httpx` (tracking + optimizer + all GPS/constraint failure scenarios)
  - Backend `vitest` + `supertest` (auth, RBAC, state machine, concurrency, idempotency, integrations, all 12 failure scenarios)
  - Frontend `vitest` + React Testing Library + Playwright E2E config/specs
- Complete documentation suite (`docs/*.md`, `README.md`, `postman/RouteSphere.postman_collection.json`, `docs/ASSESSMENT_EVIDENCE.md`).
