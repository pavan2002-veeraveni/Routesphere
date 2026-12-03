# RouteSphere — Deployment & Operations Guide

## 1. Docker Compose Stack

Services defined in `docker-compose.yml`:
1. `postgres` (`postgres:16-alpine`) — Persistent volume `postgres_data`, healthcheck `pg_isready`
2. `redis` (`redis:7-alpine`) — AOF persistence (`--appendonly yes`), healthcheck `redis-cli ping`
3. `tracking-service` (`apps/tracking-service/Dockerfile`, port `8001`)
4. `route-optimizer` (`apps/route-optimizer/Dockerfile`, port `8002`)
5. `backend` (`apps/backend/Dockerfile`, port `4000`)
6. `worker` (`apps/backend/Dockerfile`, runs `dist/workers/runner.js`)
7. `frontend` (`apps/frontend/Dockerfile`, port `3000`)
8. `nginx` (`nginx:1.27-alpine`, port `80`, routes `/api/*` -> `backend:4000` and `/` -> `frontend:3000`)

### Lifecycle Commands

```bash
# Build and start full stack
docker compose up --build -d

# Inspect container status and health
docker compose ps
docker compose logs -f backend tracking-service route-optimizer

# Apply Prisma migrations and seed synthetic data
docker compose exec backend npm --workspace=apps/backend run prisma:migrate
docker compose exec backend npm --workspace=apps/backend run prisma:seed

# Tear down stack (add -v to wipe volumes)
docker compose down
```

## 2. Database Backups & Restore Validation

- **Backup:** `./infrastructure/scripts/backup-db.sh` creates timestamped gzipped SQL dumps in `infrastructure/backups/`.
- **Restore:** `./infrastructure/scripts/restore-db.sh <file.sql.gz>` restores into PostgreSQL and validates row counts.

## 3. HTTPS & Production Hardening Checklist

- Terminate TLS at Nginx (or managed load balancer) with Let's Encrypt / ACM certificates and redirect HTTP -> HTTPS (`301`).
- Replace all dev secrets in `.env` (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `POSTGRES_PASSWORD`, `WEBHOOK_SIGNING_SECRET`).
- Configure real `MAPS_PROVIDER_MODE=sandbox|live`, `NOTIFICATIONS_PROVIDER_MODE`, and `SHIPPING_LABELS_PROVIDER_MODE` credentials in environment secret stores.
- Restrict `CORS_ORIGIN` to the production frontend origin.
- Scrape `/api/v1/health` and Python `/health` endpoints via `infrastructure/monitoring/prometheus.yml`.

## 4. Integration Status Disclosure

| Integration | Current Mode | Production Connected? | Notes |
|---|---|---|---|
| Maps & Geocoding | `mock` | No | Deterministic Midwest coordinate mock with circuit breaker & `integration_logs` |
| Email / SMS Notifications | `mock` | No | In-app notifications persist to PostgreSQL; external delivery logs simulated dispatch |
| Shipping Labels | `mock` | No | Mock ZPL/PDF label metadata generator |
| Carrier Webhooks | Verified HMAC | Ready for sandbox | Enforces `X-RouteSphere-Signature` HMAC-SHA256 verification |
