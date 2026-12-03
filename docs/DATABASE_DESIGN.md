# RouteSphere — Database Design

## 1. Relational Schema Overview

PostgreSQL 16 serves as the authoritative data store, managed via **Prisma ORM** with versioned SQL migrations (`apps/backend/prisma/migrations`).

All 36 required entities across 9 domains are modeled with explicit primary keys (UUIDs), foreign keys, unique constraints, check/enum constraints, composite lookup indexes, and timestamps (`createdAt`, `updatedAt`). Soft deletion (`deletedAt`) is used selectively on master entities (`users`, `shipments`, `vehicles`, `drivers`, `warehouses`) where audit/historical foreign-key integrity must be preserved.

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ user_sessions : has
    users ||--o{ refresh_tokens : owns
    roles ||--o{ users : assigned_to
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : mapped_in

    users ||--o| drivers : profile
    users ||--o{ shipments : creates_or_owns
    warehouses ||--o{ warehouse_zones : contains
    warehouses ||--o{ warehouse_inventory : stores
    warehouses ||--o{ warehouse_operations : logs

    shipments ||--o{ shipment_items : contains
    shipments ||--o{ shipment_stops : visits
    shipments ||--o{ shipment_status_history : tracks
    shipments ||--o{ shipment_assignments : links
    shipments ||--o{ dispatch_orders : dispatched_via
    shipments ||--o{ delivery_proofs : confirmed_by
    shipments ||--o{ eta_predictions : estimates
    shipments ||--o{ shipment_tracking_events : records

    vehicles ||--o{ vehicle_documents : has
    vehicles ||--o{ vehicle_maintenance : undergoes
    vehicles ||--o{ vehicle_availability : schedules
    vehicles ||--o{ dispatch_orders : assigned_to
    vehicles ||--o{ gps_events : emits
    vehicles ||--o| vehicle_latest_locations : projects

    drivers ||--o{ driver_documents : has
    drivers ||--o{ driver_availability : schedules
    drivers ||--o{ driver_assignments : holds
    drivers ||--o{ dispatch_orders : executes

    routes ||--o{ route_stops : sequences
    routes ||--o{ route_optimization_runs : optimized_by
    routes ||--o{ dispatch_orders : guides

    delivery_proofs ||--o| delivery_signatures : captures
    delivery_proofs ||--o{ delivery_attachments : attaches

    notification_templates ||--o{ notifications : formats
    notifications ||--o{ notification_delivery_logs : logs
```

## 3. Domain Tables Summary

### Identity & Access Management
- `users`: core account credentials (`passwordHash`), `roleId`, `isActive`, `deletedAt`, `resetTokenHash`, `resetTokenExpiresAt`.
- `roles`: `FLEET_ADMIN`, `DISPATCHER`, `DRIVER`, `WAREHOUSE_OPERATOR`, `CUSTOMER`.
- `permissions` & `role_permissions`: granular action permissions (e.g., `shipments:write`, `dispatch:assign`, `fleet:manage`).
- `user_sessions`: active login session metadata (`ipAddress`, `userAgent`, `expiresAt`, `revokedAt`).
- `refresh_tokens`: hashed refresh tokens (`tokenHash`), `familyId`, `replacedByTokenId`, `revokedAt`, `expiresAt` for rotation & reuse detection.

### Logistics & Shipments
- `shipments`: `trackingNumber` (unique), `customerId`, `createdById`, `status` (`ShipmentStatus` enum), `priority`, `totalWeightKg`, `totalVolumeM3`, `originAddress`, `destinationAddress`, `scheduledPickupAt`, `scheduledDeliveryAt`, `actualDeliveredAt`, `cancelledReason`, `deletedAt`.
- `shipment_items`: SKU, description, quantity, `weightKg`, `volumeM3`, `hazmat`.
- `shipment_stops`: `stopOrder`, `stopType` (`PICKUP`, `WAYPOINT`, `DELIVERY`), `address`, `lat`, `lng`, `windowStart`, `windowEnd`, `status`, `arrivedAt`, `departedAt`.
- `shipment_status_history`: immutable audit of `fromStatus`, `toStatus`, `actorId`, `reason`, `notes`, `occurredAt`.
- `shipment_assignments`: links shipment to active `dispatchOrderId`, `driverId`, `vehicleId`, `assignedAt`, `unassignedAt`.

### Fleet & Drivers
- `vehicles`: `vin` (unique), `plateNumber` (unique), `make`, `model`, `year`, `vehicleType`, `maxWeightKg`, `maxVolumeM3`, `status` (`AVAILABLE`, `IN_USE`, `MAINTENANCE`, `RETIRED`), `currentOdometerKm`, `deletedAt`.
- `vehicle_documents`, `vehicle_maintenance`, `vehicle_availability`.
- `drivers`: `userId` (unique FK), `licenseNumber` (unique), `licenseExpiry`, `phone`, `status` (`AVAILABLE`, `ON_DUTY`, `OFF_DUTY`, `SUSPENDED`), `rating`, `deletedAt`.
- `driver_documents`, `driver_availability`, `driver_assignments`.

### Warehouses
- `warehouses`: `code` (unique), `name`, `address`, `lat`, `lng`, `capacityUnits`, `isActive`.
- `warehouse_zones`, `warehouse_inventory`, `warehouse_operations` (`INBOUND`, `OUTBOUND`, `LOADING`, `UNLOADING`).

### Routing & Dispatch
- `routes`: `name`, `status`, `vehicleId`, `driverId`, `totalDistanceKm`, `estimatedDurationMin`, `polylineJson`.
- `route_stops`: `sequenceOrder`, `shipmentStopId`, `lat`, `lng`, `plannedArrivalAt`, `plannedDepartureAt`, `distanceFromPrevKm`.
- `route_optimization_runs`: `algorithm`, `inputPayload`, `outputPayload`, `feasible`, `violationsJson`, `computeTimeMs`.
- `dispatch_orders`: `dispatchNumber` (unique), `shipmentId`, `driverId`, `vehicleId`, `routeId`, `status` (`PENDING`, `ASSIGNED`, `ACTIVE`, `COMPLETED`, `CANCELLED`), `scheduledStartAt`, `scheduledEndAt`, `version` (optimistic locking + transactional conflict check).

### Tracking & ETA
- `gps_events`: immutable append-only telemetry with unique `eventId`, `vehicleId`, `driverId`, `lat`, `lng`, `speedKmh`, `heading`, `accuracyM`, `recordedAt`, `receivedAt`, `source`, `isValid`, `validationFlagsJson`. Indexed on `(vehicleId, recordedAt DESC)`.
- `vehicle_latest_locations`: 1 row per `vehicleId` (`vehicleId` PK/unique), `lastEventId`, `lat`, `lng`, `speedKmh`, `heading`, `recordedAt`, `updatedAt`. Updated only if incoming `recordedAt` is newer.
- `shipment_tracking_events`: shipment-level milestone & location snapshots.
- `eta_predictions`: `shipmentId`, `vehicleId`, `predictedEta`, `remainingDistanceKm`, `estimatedSpeedKmh`, `delayMinutes`, `isDelayed`, `modelVersion`, `assumptionsJson`, `calculatedAt`.

### Delivery, Notifications & System
- `delivery_proofs`, `delivery_signatures`, `delivery_attachments`.
- `notifications`, `notification_templates`, `notification_delivery_logs`.
- `audit_logs`, `integration_logs`, `idempotency_keys`, `background_job_failures`.

## 4. Concurrency, Integrity & Indexing Strategy

- **Concurrent Dispatch Locking:** `POST /dispatch/:id/assign` executes inside `prisma.$transaction` using row-level locking (`SELECT ... FOR UPDATE` on driver/vehicle/dispatch rows) to verify no overlapping `ASSIGNED`/`ACTIVE` `dispatch_orders` exist for the target driver or vehicle.
- **Duplicate GPS Prevention:** `gps_events.eventId` carries a `UNIQUE` index. Duplicate submissions return cleanly with `deduplicated: true` without throwing unhandled DB errors or duplicating rows.
- **Key Indexes:**
  - `shipments(status, createdAt DESC)`, `shipments(customerId, status)`
  - `gps_events(vehicleId, recordedAt DESC)`
  - `dispatch_orders(driverId, status)`, `dispatch_orders(vehicleId, status)`
  - `notifications(userId, isRead, createdAt DESC)`
  - `audit_logs(entityType, entityId, createdAt DESC)`
