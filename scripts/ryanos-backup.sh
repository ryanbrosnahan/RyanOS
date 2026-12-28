#!/usr/bin/env bash
# Nightly RyanOS backup. Dumps the database, restores the dump into a throwaway
# container with no network, compares every table with the source, and only then
# keeps it and tidies old ones. Never writes to the live database.
set -euo pipefail
umask 077

BACKUP_DIR="${RYANOS_BACKUP_DIR:?set RYANOS_BACKUP_DIR to a directory on a different disk from the database}"
STATUS_DIR="${RYANOS_BACKUP_STATUS_DIR:?set RYANOS_BACKUP_STATUS_DIR}"
CONTAINER="${RYANOS_BACKUP_CONTAINER:-ryanos-postgres}"
IMAGE="${RYANOS_BACKUP_IMAGE:-pgvector/pgvector:pg16}"
KEEP_DAILY="${RYANOS_BACKUP_KEEP_DAILY:-14}"
KEEP_WEEKLY="${RYANOS_BACKUP_KEEP_WEEKLY:-8}"
KEEP_MONTHLY="${RYANOS_BACKUP_KEEP_MONTHLY:-12}"
GUARD_MARKER="${RYANOS_GUARD_MARKER:-/run/docker-churn-guard.tripped}"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="ryanos-nightly-$stamp.dump"
test_container="ryanos-restore-test-$stamp"
inside="/tmp/$name"
work=""
dump_bytes=0
tables=0
rows=0
started_test=0
stage="starting"

mkdir -p "$BACKUP_DIR" "$STATUS_DIR"
exec 9>"$BACKUP_DIR/.lock"
flock -n 9 || { echo "Another backup is running." >&2; exit 1; }
work="$(mktemp -d "$BACKUP_DIR/.work.XXXXXX")"

backups() { find "$BACKUP_DIR" -maxdepth 1 -type f -name 'ryanos-nightly-????????T??????Z.dump' -printf '%f\n' | sort -r; }

write_status() { # ok message
  local now good oldest kept restore=''
  now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  kept="$(backups | wc -l)"
  oldest="$(backups | tail -n 1 | sed -nE 's/^ryanos-nightly-(....)(..)(..)T(..)(..)(..)Z\.dump$/\1-\2-\3T\4:\5:\6Z/p')"
  good="$(backups | head -n 1 | sed -nE 's/^ryanos-nightly-(....)(..)(..)T(..)(..)(..)Z\.dump$/\1-\2-\3T\4:\5:\6Z/p')"
  if [ "$1" = true ]; then restore=",\"restoreTest\":{\"ok\":true,\"tables\":$tables,\"rows\":$rows}"; fi
  printf '{"finishedAt":"%s","ok":%s,"message":"%s","sizeBytes":%s,"kept":%s%s%s%s}\n' \
    "$now" "$1" "$2" "$dump_bytes" "$kept" \
    "${oldest:+,\"oldest\":\"$oldest\"}" "${good:+,\"lastGoodAt\":\"$good\"}" "$restore" >"$STATUS_DIR/.status.tmp"
  # The web app reads this as another user; it holds times, sizes and counts only.
  chmod 0644 "$STATUS_DIR/.status.tmp"
  mv "$STATUS_DIR/.status.tmp" "$STATUS_DIR/status.json"
}

cleanup() {
  local code=$?
  trap - EXIT
  set +e
  docker exec "$CONTAINER" rm -f "$inside" >/dev/null 2>&1
  if [ "$started_test" = 1 ]; then docker rm -f "$test_container" >/dev/null 2>&1; fi
  if [ -n "$work" ]; then rm -rf "$work"; fi
  if [ "$code" -ne 0 ]; then
    write_status false "Stopped while $stage. Earlier backups were not touched."
    echo "Backup failed while $stage." >&2
  fi
  exit "$code"
}
trap cleanup EXIT

if [ -e "$GUARD_MARKER" ]; then
  stage="waiting for the Docker guard to be cleared"
  exit 1
fi

# One line per table: name and row count.
counts_sql="select format('select %L, count(*) from %I.%I;', schemaname || '.' || tablename, schemaname, tablename)
  from pg_tables where schemaname in ('public', 'drizzle') order by 1"

stage="saving the database"
# The dump and the counts share one snapshot, so writes during the backup cannot make them disagree.
docker exec -i "$CONTAINER" sh -c 'exec psql -X -q -At -F "|" -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' >"$work/source.txt" <<SQL
begin isolation level repeatable read read only;
select pg_export_snapshot() as snap \gset
\setenv SNAP :snap
\! pg_dump -Fc --snapshot="\$SNAP" -U "\$POSTGRES_USER" -d "\$POSTGRES_DB" -f "$inside" || rm -f "$inside"
$counts_sql \gexec
commit;
SQL
docker cp "$CONTAINER:$inside" "$work/$name" >/dev/null
docker exec "$CONTAINER" rm -f "$inside"
test -s "$work/$name"
test -s "$work/source.txt"
dump_bytes="$(stat -c%s "$work/$name")"

stage="testing that it restores"
docker run -d --rm --pull never --name "$test_container" --network none --memory 1g --cpus 1 \
  -e POSTGRES_USER=ryanos -e POSTGRES_DB=ryanos -e POSTGRES_HOST_AUTH_METHOD=trust "$IMAGE" >/dev/null
started_test=1
ready=0
for _ in $(seq 1 60); do
  # Over TCP: the image runs a socket-only server first while it sets itself up.
  if docker exec "$test_container" pg_isready -q -h 127.0.0.1 -U ryanos -d ryanos; then ready=1; break; fi
  sleep 1
done
[ "$ready" = 1 ]
docker exec -i "$test_container" pg_restore -h 127.0.0.1 -U ryanos -d ryanos --no-owner --no-privileges --exit-on-error <"$work/$name"
docker exec -i "$test_container" psql -X -q -At -F '|' -v ON_ERROR_STOP=1 -h 127.0.0.1 -U ryanos -d ryanos >"$work/restored.txt" <<SQL
$counts_sql \gexec
SQL
diff "$work/source.txt" "$work/restored.txt" >&2
tables="$(wc -l <"$work/source.txt")"
rows="$(awk -F'|' '{ total += $2 } END { print total + 0 }' "$work/source.txt")"
[ "$tables" -gt 10 ]

stage="storing it"
( cd "$work" && sha256sum "$name" >"$name.sha256" )
mv "$work/$name.sha256" "$BACKUP_DIR/$name.sha256"
mv "$work/$name" "$BACKUP_DIR/$name"
sync "$BACKUP_DIR/$name"

stage="tidying old backups"
# Keep the newest of each recent day, week and month. Only files this script made are considered.
keep_newest_per() { # date-format limit
  local file day group seen='|' count=0
  while read -r file; do
    day="${file#ryanos-nightly-}"; day="${day%%T*}"
    group="$(date -u -d "$day" "+$1")"
    case "$seen" in *"|$group|"*) continue ;; esac
    seen="$seen$group|"; count=$((count + 1))
    [ "$count" -le "$2" ] || break
    echo "$file"
  done < <(backups)
}
{ keep_newest_per %Y%m%d "$KEEP_DAILY"; keep_newest_per %G%V "$KEEP_WEEKLY"; keep_newest_per %Y%m "$KEEP_MONTHLY"; } | sort -u >"$work/keep.txt"
grep -qxF "$name" "$work/keep.txt"
backups | while read -r file; do
  if ! grep -qxF "$file" "$work/keep.txt"; then rm -f "$BACKUP_DIR/$file" "$BACKUP_DIR/$file.sha256"; fi
done

write_status true "Saved and restored successfully."
echo "Backup $name: $dump_bytes bytes, $tables tables, $rows rows, restore test passed."
