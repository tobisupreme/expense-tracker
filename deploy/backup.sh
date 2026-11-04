#!/usr/bin/env bash
# Compressed pg_dump into ./backups, keeping BACKUP_KEEP_DAYS (default 14) days of files.
# Runs before every deploy; for daily backups add to the deploy user's crontab:
#   15 3 * * * cd ~/expense-tracker && bash deploy/backup.sh daily >> backups/cron.log 2>&1
# Restore: gunzip -c backups/<file>.sql.gz | docker compose -f docker-compose.prod.yml --env-file .env.prod --env-file .env.deploy exec -T postgres psql -U expense expense
set -euo pipefail
cd "$(dirname "$0")/.."
LABEL=${1:-manual}
KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
mkdir -p backups
touch .env.deploy
file="backups/$(date -u +%Y%m%dT%H%M%SZ)-${LABEL}.sql.gz"
docker compose -f docker-compose.prod.yml --env-file .env.prod --env-file .env.deploy \
  exec -T postgres pg_dump -U expense expense | gzip > "$file"
echo "[backup] wrote $file ($(du -h "$file" | cut -f1))"
# ponytail: backups stay on the same disk; copy them off-box (rclone/restic to object storage) for real disaster recovery.
find backups -name '*.sql.gz' -mtime +"$KEEP_DAYS" -delete
