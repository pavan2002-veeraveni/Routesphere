# RouteSphere — Security Architecture

## 1. Authentication & Token Lifecycle

- **Password Hashing:** `bcryptjs` with configurable work factor (`BCRYPT_ROUNDS`, default `10`). Plaintext passwords are never stored or logged.
- **Access Tokens:** Short-lived JWTs (`15m`) signed with `JWT_ACCESS_SECRET` carrying `sub`, `email`, `role`, `driverId`, and `sessionId`.
- **Refresh Tokens:** Stored as SHA-256 hashes in `refresh_tokens` with `familyId` rotation tracking. Presenting a revoked or reused refresh token immediately revokes the entire token family.
- **Password Reset:** Time-bounded (`30m`) single-use reset tokens stored hashed (`resetTokenHash`) and invalidating all active sessions upon completion.

## 2. Server-Side RBAC & Resource-Level Ownership

Authorization is enforced in Express middleware (`requireAuth`, `requireRole`) and service methods—never solely on the frontend:
- **`CUSTOMER`**: Restricted to shipments where `customerId === req.user.id`. Denied `/users`, `/dispatch`, `/fleet`, `/drivers`, `/analytics`.
- **`DRIVER`**: Restricted to assigned shipments/dispatches (`driverId === req.user.driverId`). Can only submit GPS events for vehicles in an active/assigned `DispatchOrder`.
- **`WAREHOUSE_OPERATOR`**: Restricted to warehouse inventory/operations and permitted shipment staging transitions.
- **`DISPATCHER`**: Full operational control over shipments, dispatch, routes, and live tracking without user-admin privileges.
- **`FLEET_ADMIN`**: Full administrative access across all modules and `audit_logs`.

## 3. Transport, Input, & Log Hygiene

- **Headers & CORS:** `helmet()` security headers + strict `CORS_ORIGIN` allowlist + Nginx `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`.
- **Validation:** Every endpoint validates `params`, `query`, and `body` with Zod schemas.
- **SQL Injection Prevention:** All queries use Prisma ORM parameterized bindings (`$queryRaw` uses tagged template parameters, never string concatenation).
- **Rate Limiting:** Global API limiter (`300 req/min`) and strict auth endpoint limiter (`30 req/15m`).
- **Webhook Security:** `POST /api/v1/integrations/webhooks/carrier` enforces constant-time HMAC-SHA256 verification (`crypto.timingSafeEqual`) via `X-RouteSphere-Signature`.
- **Log Redaction:** Pino redacts `authorization`, `cookie`, `password`, `passwordHash`, `accessToken`, `refreshToken`.
