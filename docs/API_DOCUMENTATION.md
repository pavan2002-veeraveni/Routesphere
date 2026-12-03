# RouteSphere — API Documentation

## Base URLs & Interactive Specs

- **Express Core API:** `http://localhost:4000/api/v1`
- **Swagger UI:** `http://localhost:4000/api/v1/docs`
- **OpenAPI JSON:** `http://localhost:4000/api/v1/openapi.json`
- **Postman Collection:** [RouteSphere.postman_collection.json](../postman/RouteSphere.postman_collection.json)
- **FastAPI Tracking Service OpenAPI:** `http://localhost:8001/docs`
- **Python Route Optimizer OpenAPI:** `http://localhost:8002/docs`

## Authentication Header

```http
Authorization: Bearer <accessToken>
```

Critical mutations such as `POST /api/v1/dispatch/:id/assign` also honor:

```http
Idempotency-Key: <unique-client-key>
```

## Core API Endpoints (`/api/v1`)

| Group | Method & Path | Roles | Description |
|---|---|---|---|
| System | `GET /health`, `GET /ready` | Public | Liveness and dependency readiness |
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/forgot-password`, `POST /auth/reset-password` | Public | JWT issuance, refresh rotation, password reset |
| Auth | `POST /auth/logout`, `GET /auth/me` | Authenticated | Session revocation and profile |
| Users | `GET/POST /users`, `GET/PATCH/DELETE /users/:id` | `FLEET_ADMIN` | User lifecycle & role management |
| Shipments | `GET/POST /shipments`, `GET/PATCH/DELETE /shipments/:id`, `GET /shipments/:id/history`, `GET /shipments/:id/tracking` | Role-scoped | Shipment CRUD, state machine transitions, tracking |
| Fleet | `GET/POST /vehicles`, `GET/PATCH/DELETE /vehicles/:id`, `GET /vehicles/:id/maintenance` | `FLEET_ADMIN`, `DISPATCHER` | Vehicle management & maintenance history |
| Drivers | `GET/POST /drivers`, `GET/PATCH /drivers/:id`, `GET /drivers/:id/assignments` | `FLEET_ADMIN`, `DISPATCHER`, `DRIVER` (self) | Driver management & assignment schedule |
| Warehouses | `GET/POST /warehouses`, `GET/PATCH /warehouses/:id`, `POST /warehouses/:id/operations` | Staff | Warehouse zones, inventory & dock ops |
| Routes | `GET/POST /routes`, `GET /routes/:id`, `POST /routes/optimize`, `POST /routes/:id/recalculate` | `FLEET_ADMIN`, `DISPATCHER` | Route management & Python optimizer bridge |
| Dispatch | `GET/POST /dispatch`, `POST /dispatch/:id/assign`, `POST /dispatch/:id/cancel` | `FLEET_ADMIN`, `DISPATCHER` | Concurrency-safe driver/vehicle dispatch |
| Tracking | `POST /tracking/events`, `GET /tracking/vehicles/:id/latest`, `GET /tracking/vehicles/:id/history`, `GET /tracking/shipments/:id`, `POST /tracking/simulator/run` | Role-scoped | GPS event ingestion, projections & simulator |
| ETA | `GET /shipments/:id/eta`, `POST /eta/recalculate` | Role-scoped | ETA lookup and recalculation |
| Deliveries | `POST /deliveries/:id/status`, `POST/GET /deliveries/:id/proof` | `FLEET_ADMIN`, `DISPATCHER`, `DRIVER` | Delivery milestones & POD + signature |
| Maintenance | `GET/POST /maintenance`, `PATCH /maintenance/:id` | `FLEET_ADMIN`, `DISPATCHER` | Service scheduling and completion |
| Notifications | `GET /notifications`, `PATCH /notifications/:id/read` | Authenticated | In-app notifications |
| Analytics | `GET /analytics/dashboard`, `/shipments`, `/fleet`, `/deliveries`, `/drivers` | Staff | Operational metrics & reports |
| Integrations | `GET /integrations/status`, `GET /integrations/logs`, `POST /integrations/geocode`, `POST /integrations/labels`, `POST /integrations/webhooks/carrier` | Staff / HMAC Webhook | Mock/sandbox adapters & webhook verification |

## Standard Error Format

```json
{
  "error": {
    "code": "CONFLICT",
    "message": "Driver already has overlapping dispatch DSP-099",
    "details": { "conflictingDispatchId": "..." },
    "requestId": "uuid-correlation-id"
  }
}
```
