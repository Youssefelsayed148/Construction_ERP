#!/bin/sh
# Restores one backup made by backup-daily.sh into a Docker Compose installation.
#   sh backend/src/scripts/backup-restore.sh <backup folder> --replace-data
# Nothing is deleted: the current database is kept under the name <db>_before_<time>, and the backed-up files are
# copied over the uploads volume (files added after the backup stay there).
# The application is left stopped. Put the matching program version in place first, then start it.
set -eu
[ "$#" -eq 2 ] && [ "$2" = "--replace-data" ] || { echo "Usage: sh backup-restore.sh <backup folder> --replace-data" >&2; exit 2; }
backup=$(cd "$1" && pwd)
cd "$(dirname "$0")/../../.."
ENV_FILE=${ENV_FILE:-.env.docker}
compose() { docker compose --env-file "$ENV_FILE" "$@"; }

(cd "$backup" && sha256sum -c SHA256SUMS)

compose stop backend
stamp=$(date -u +%Y%m%d%H%M%S)
# $1 = time stamp. Inside the single quotes every variable is expanded in the db container.
compose exec -T db sh -c 'exec psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d postgres \
  -c "ALTER DATABASE \"$POSTGRES_DB\" RENAME TO \"${POSTGRES_DB}_before_$1\"" \
  -c "CREATE DATABASE \"$POSTGRES_DB\" TEMPLATE template0"' sh "$stamp" </dev/null
if ! compose exec -T db sh -c 'exec pg_restore --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <"$backup/database.dump"; then
  compose exec -T db sh -c 'exec psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d postgres \
    -c "ALTER DATABASE \"$POSTGRES_DB\" RENAME TO \"${POSTGRES_DB}_failed_$1\"" \
    -c "ALTER DATABASE \"${POSTGRES_DB}_before_$1\" RENAME TO \"$POSTGRES_DB\""' sh "$stamp" </dev/null
  echo "RESTORE_FAILED: the previous database is back in place; uploads were not touched." >&2
  exit 1
fi
compose run --rm --no-deps -T backend tar -C /app/uploads -xzf - <"$backup/uploads.tar.gz"
echo "RESTORE_OK from $backup. Previous database kept as <db>_before_$stamp. The application is stopped."
