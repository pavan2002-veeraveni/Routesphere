# RouteSphere — Codebase Analysis

## 1. Repository Audit Summary

**Audit Date:** 2026-12-03  
**Workspace Path:** `c:\Users\chinn\Downloads\Routesphere`

### Existing Directory Structure

```text
Routesphere/
└── .vscode/
    └── settings.json
```

### Findings

1. **Application Code:** No frontend, backend, Python microservices, database schemas, or Dockerfiles currently exist in the repository.
2. **Version Control:** No `.git` directory is initialized inside `Routesphere/` itself (a parent-directory git repository exists outside the project root, so initializing a dedicated `git init` inside `Routesphere/` is required to isolate project history, branches, and CI/CD).
3. **IDE Configuration:** `.vscode/settings.json` contains standard `files.exclude` rules for VCS and OS metadata files and will be preserved untouched.
4. **Runtime Toolchain Verified on Host:**
   - Node.js `v24.13.0` / npm `11.6.2`
   - Python `3.13.15` / pip `26.3` / pytest `9.2.0`
   - Git `2.51.0`
   - Docker Desktop installation directory present (`C:\Program Files\Docker`)
   - PostgreSQL installation directory present (`C:\Program Files\PostgreSQL`)

### Implications for Initialization

Because the repository is effectively empty (greenfield aside from `.vscode/settings.json`), RouteSphere must be initialized cleanly as a modular monorepo with:
- `apps/frontend` (Next.js App Router + TypeScript + Tailwind CSS + Shadcn-style UI + TanStack Query + React Hook Form + Zod + Recharts + Leaflet)
- `apps/backend` (Express.js + TypeScript + Prisma ORM + PostgreSQL + Redis + BullMQ + Zod + OpenAPI/Swagger)
- `apps/tracking-service` (Python 3 + FastAPI + Pydantic + NumPy + HTTPX + pytest)
- `apps/route-optimizer` (Python 3 + FastAPI + Pydantic + NumPy + HTTPX + pytest)
- `packages/shared-types`, `packages/api-contracts`, `packages/shared-config`
- `infrastructure/` (Docker/Nginx/monitoring/backup scripts)
- `docs/`, `postman/`, `.github/workflows/`

## 2. Dependency & Compatibility Notes

- **Node.js 24 & TypeScript:** All Node packages (`apps/backend`, `apps/frontend`, `packages/*`) will target Node 20+ / ES2022 with strict TypeScript.
- **Prisma ORM:** Versioned migrations targeting PostgreSQL 16 (`prisma/schema.prisma`, `prisma/migrations/`, `prisma/seed.ts`).
- **Python 3.13:** FastAPI, Pydantic v2, NumPy, HTTPX, and pytest must use versions with Python 3.13 wheels/compatibility.
- **Leaflet in Next.js App Router:** Leaflet requires `window`, so map components must be dynamically imported with `ssr: false` inside Client Components.
- **Cross-Service Boundaries:** Express owns all authoritative logistics state in PostgreSQL. Python services remain stateless/projection-focused over well-defined HTTP/JSON contracts and never duplicate authoritative business tables.

## 3. Preserved Files

- `.vscode/settings.json` — Preserved without modification.
