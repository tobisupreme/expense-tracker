#!/usr/bin/env bash
# Runs ON the VPS. CI calls it over SSH after pushing images to GHCR:
#   echo "$REGISTRY_TOKEN" | ssh deploy@vps 'bash expense-tracker/deploy/remote-deploy.sh sha-abc1234 <github-user>'
# Manual rollback on the box (images already pulled, or public):
#   bash deploy/remote-deploy.sh sha-<older>
#
# Steps: disk guard → pull → pre-deploy DB backup → up → wait for API health (auto-rollback on failure)
#        → prune old images. Volumes are NEVER pruned (pgdata lives there).
set -euo pipefail

TAG=${1:?usage: remote-deploy.sh <image-tag> [registry-user]}
REGISTRY_USER=${2:-}
MIN_FREE_GB=${MIN_FREE_GB:-3}
KEEP_IMAGES_HOURS=${KEEP_IMAGES_HOURS:-168} # unused images younger than this stay, so rollbacks don't re-pull

cd "$(dirname "$0")/.."
log() { echo "[deploy $(date -u +%H:%M:%S)] $*"; }
compose() { docker compose -f docker-compose.prod.yml --env-file .env.prod --env-file .env.deploy "$@"; }

[[ -f .env.prod ]] || { log ".env.prod is missing: copy deploy/.env.prod.example and fill it in (docs/deploy.md)"; exit 1; }
touch .env.deploy
PREV=$(sed -n 's/^IMAGE_TAG=//p' .env.deploy)
log "deploying $TAG (currently: ${PREV:-nothing})"

# 1. Disk guard: free space first, then refuse to deploy onto a nearly full disk.
#    Checks both this directory (backups) and Docker's data dir (images, logs, volumes), which are
#    often on different filesystems. The parent of DockerRootDir is used: the dir itself is root-only.
DOCKER_FS=$(dirname "$(docker info -f '{{.DockerRootDir}}')")
free_gb() {
  local a b
  a=$(df -BG --output=avail . | tail -1 | tr -dc '0-9')
  b=$(df -BG --output=avail "$DOCKER_FS" | tail -1 | tr -dc '0-9')
  echo $(( a < b ? a : b ))
}
if (( $(free_gb) < MIN_FREE_GB )); then
  log "only $(free_gb)G free, pruning unused images"
  docker image prune -af --filter "until=${KEEP_IMAGES_HOURS}h" >/dev/null
  (( $(free_gb) >= MIN_FREE_GB )) || { log "still only $(free_gb)G free (< ${MIN_FREE_GB}G): aborting, nothing changed"; exit 1; }
fi

# 2. Pull with the CI job's short-lived token (read from stdin; never stored on the box).
if [[ -n "$REGISTRY_USER" ]]; then
  docker login ghcr.io -u "$REGISTRY_USER" --password-stdin >/dev/null
  trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT
fi
echo "IMAGE_TAG=$TAG" > .env.deploy
if ! compose pull --quiet api web site; then
  log "pull failed: keeping ${PREV:-current} running"
  echo "IMAGE_TAG=$PREV" > .env.deploy
  exit 1
fi

# 3. Backup before the new API runs its migrations.
if [[ -n "$(compose ps -q postgres 2>/dev/null)" ]]; then
  bash deploy/backup.sh "pre-deploy-${TAG}"
fi

# 4. Start the new version.
compose up -d --remove-orphans

# 5. Wait for the API's container healthcheck; roll back if it never gets healthy.
api=$(compose ps -q api)
for _ in $(seq 1 60); do
  status=$(docker inspect -f '{{.State.Health.Status}}' "$api" 2>/dev/null || echo starting)
  [[ "$status" = healthy ]] && break
  [[ "$status" = unhealthy ]] && break # Docker already gave up on it: don't wait out the clock
  sleep 2
done
if [[ "$status" != healthy ]]; then
  log "API did not become healthy (status: $status). Last log lines:"
  compose logs --tail 40 api || true
  if [[ -n "$PREV" ]]; then
    log "rolling back to $PREV (note: database migrations are not reverted)"
    echo "IMAGE_TAG=$PREV" > .env.deploy
    compose up -d --remove-orphans
  fi
  exit 1
fi
log "API healthy on $TAG"

# 6. Housekeeping: drop images no container uses and older than KEEP_IMAGES_HOURS.
docker image prune -af --filter "until=${KEEP_IMAGES_HOURS}h" >/dev/null
docker system df
df -h . "$DOCKER_FS" | tail -n +2 | sort -u
log "done"
