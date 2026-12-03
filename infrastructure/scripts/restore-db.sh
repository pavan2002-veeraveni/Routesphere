#!/usr/bin/env bash
set -euo pipefail

BACKUP_FILE="${1:?Usage: restore-db.sh <path-to-sql.gz>}"
echo "Restoring PostgreSQL from ${BACKUP_FILE}..."
gunzip -c "${BACKUP_FILE}" | docker compose exec -T postgres psql -U "${POSTGRES_USER:-routesphere}" "${POSTGRES_DB:-routesphere}"
echo "Restore complete. Verifying row counts..."
docker compose exec -T postgres psql -U "${POSTGRES_USER:-routesphere}" "${POSTGRES_DB:-routesphere}" -c "SELECT count(*) AS shipments FROM shipments;"
