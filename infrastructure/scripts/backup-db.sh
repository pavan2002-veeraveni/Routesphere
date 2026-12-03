#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-./infrastructure/backups}"
TIMESTAMP=$(date -u +"%Y%m%d_%H%M%S")
OUT_FILE="${BACKUP_DIR}/routesphere_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
echo "Creating PostgreSQL backup at ${OUT_FILE}..."
docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-routesphere}" "${POSTGRES_DB:-routesphere}" | gzip > "${OUT_FILE}"
echo "Backup complete: ${OUT_FILE}"
