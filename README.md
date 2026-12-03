# RouteSphere

**Logistics, Fleet, Shipment, Dispatch & Real-Time Delivery Tracking Platform**

RouteSphere is a production-style, service-oriented logistics management platform built with Next.js App Router, Express.js + Prisma ORM (PostgreSQL), Redis + BullMQ, and two independent Python FastAPI microservices (GPS Tracking/ETA and Capacitated Route Optimization).

## Architecture Overview

- **`apps/frontend`** (Port `3000`) — Next.js 15 App Router, React, TypeScript, Tailwind CSS, TanStack Query, React Hook Form + Zod, Recharts, Leaflet maps, Axios client with JWT refresh rotation.
- **`apps/backend`** (Port `4000`) — Express.js Core API, TypeScript, Prisma ORM, PostgreSQL authoritative data store, Redis/BullMQ workers, Zod validation, Swagger/OpenAPI (`/api/v1/docs`).
- **`apps/tracking-service`** (Port `8001`) — Python 3 + FastAPI GPS ingestion, validation, deduplication, out-of-order latest-location projection, ETA computation, and GPS scenario simulator.
- **`apps/route-optimizer`** (Port `8002`) — Python 3 + FastAPI capacitated, time-windowed, precedence-aware nearest-neighbor + 2-opt route optimizer.
- **`packages/*`** — `@routesphere/shared-types`, `@routesphere/api-contracts`, `@routesphere/shared-config`.

## Quick Start (Docker Compose)

```bash
cp .env.example .env
docker compose up --build -d
docker compose ps
docker compose exec backend npm --workspace=apps/backend run prisma:migrate
docker compose exec backend npm --workspace=apps/backend run prisma:seed
```

### Demo Accounts (`Password123!`)

| Role | Email |
|---|---|
| `FLEET_ADMIN` | `admin@routesphere.local` |
| `DISPATCHER` | `dispatcher@routesphere.local` |
| `DRIVER` | `driver1@routesphere.local` |
| `WAREHOUSE_OPERATOR` | `warehouse@routesphere.local` |
| `CUSTOMER` | `customer@routesphere.local` |

## Local Development & Verification

```bash
# Build shared packages & generate Prisma client
npm --workspace=packages/shared-types run build
npm --workspace=packages/api-contracts run build
npm --workspace=packages/shared-config run build
npm --workspace=apps/backend run prisma:generate

# Run automated test suites
npm --workspace=apps/backend run test
npm --workspace=apps/frontend run test
cd apps/tracking-service && python -m pytest -v
cd apps/route-optimizer && python -m pytest -v
```

## Documentation Index

- [Codebase Guide](docs/CODEBASE.md)
- [Requirements Specification](docs/REQUIREMENTS.md)
- [Codebase Analysis](docs/CODEBASE_ANALYSIS.md)
- [System Design](docs/SYSTEM_DESIGN.md)
- [Database Design](docs/DATABASE_DESIGN.md)
- [Implementation Plan](docs/IMPLEMENTATION_PLAN.md)
- [API Documentation](docs/API_DOCUMENTATION.md)
- [Security Architecture](docs/SECURITY.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Testing Strategy & Results](docs/TESTING.md)
- [Assessment Evidence Matrix](docs/ASSESSMENT_EVIDENCE.md)
