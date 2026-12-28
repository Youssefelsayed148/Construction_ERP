#!/bin/sh
# Backup of a Docker Compose installation: the database and the uploaded files. Run on the server, from anywhere:
#   sh backend/src/scripts/backup-daily.sh
# Settings (environment): ENV_FILE (.env.docker), BACKUP_DIR ($HOME/erp-backups),
#   KEEP_DAYS (empty = never delete old backups). COMPOSE_PROJECT_NAME and COMPOSE_FILE work as usual.
# Needs the db service running. Writes <BACKUP_DIR>/<UTC time>/{database.dump,uploads.tar.gz,SHA256SUMS}.
# A folder that still ends in .partial is a failed backup.
set -eu
umask 077
cd "$(dirname "$0")/../../.."
ENV_FILE=${ENV_FILE:-.env.docker}
BACKUP_DIR=${BACKUP_DIR:-$HOME/erp-backups}
KEEP_DAYS=${KEEP_DAYS:-}
compose() { docker compose --env-file "$ENV_FILE" "$@"; }

stamp=$(date -u +%Y%m%dT%H%M%SZ)
partial="$BACKUP_DIR/$stamp.partial"
mkdir -p "$partial"

# The database first: a file uploaded in between is then an extra file, never a missing one.
compose exec -T db sh -c 'exec pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' </dev/null >"$partial/database.dump"
compose run --rm --no-deps -T backend tar -C /app/uploads -czf - . </dev/null >"$partial/uploads.tar.gz"

# Both files must be readable before the backup counts.
compose exec -T db pg_restore --list <"$partial/database.dump" >/dev/null
tar -tzf - <"$partial/uploads.tar.gz" >/dev/null
(cd "$partial" && sha256sum database.dump uploads.tar.gz >SHA256SUMS)
mv "$partial" "$BACKUP_DIR/$stamp"

if [ -n "$KEEP_DAYS" ]; then
  find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20??????T??????Z' -mtime +"$KEEP_DAYS" -exec rm -rf {} +
fi
echo "BACKUP_OK $BACKUP_DIR/$stamp"
