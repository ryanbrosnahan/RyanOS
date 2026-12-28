#!/usr/bin/env bash
# Exercises ryanos-backup.sh against a disposable local PostgreSQL, with Docker replaced by a shim.
# Needs PostgreSQL 16 server binaries with pgvector. Never touches Docker or a real database.
set -euo pipefail
script="$(cd -- "$(dirname -- "$0")" && pwd)/ryanos-backup.sh"
bin="$(ls -d /usr/lib/postgresql/16/bin)"
root="$(mktemp -d)"
as_user=()
if [ "$(id -u)" = 0 ]; then chown postgres "$root"; as_user=(runuser -u postgres --); fi
stop() { "${as_user[@]}" "$bin/pg_ctl" -D "$root/source" -m immediate stop >/dev/null 2>&1 || true
  "${as_user[@]}" "$bin/pg_ctl" -D "$root/copy" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap stop EXIT
start_cluster() { # name port
  "${as_user[@]}" "$bin/initdb" -A trust -U ryanos -D "$root/$1" >/dev/null
  "${as_user[@]}" "$bin/pg_ctl" -D "$root/$1" -o "-p $2 -k $root" -w start >/dev/null
  "$bin/createdb" -h 127.0.0.1 -p "$2" -U ryanos ryanos
}
start_cluster source 55441
mkdir "$root/bin" "$root/backups" "$root/status"
cat >"$root/bin/docker" <<SHIM
#!/usr/bin/env bash
set -euo pipefail
export POSTGRES_USER=ryanos POSTGRES_DB=ryanos PGHOST=127.0.0.1 PATH="$bin:\$PATH"
case "\$1" in
  run) [ ! -e "$root/no-start" ] || exit 1
    "$bin/dropdb" -p 55442 -U ryanos --if-exists ryanos; "$bin/createdb" -p 55442 -U ryanos ryanos ;;
  rm) : ;;
  cp) cp "\${2#*:}" "\$3" ;;
  exec) shift; [ "\$1" != -i ] || shift; target="\$1"; shift
    if [[ "\$target" == ryanos-restore-test-* ]]; then export PGPORT=55442; else export PGPORT=55441; fi
    if [ "\$1" = pg_restore ] && [ -e "$root/lose-a-row" ]; then "\$@"; psql -U ryanos -d ryanos -qc 'delete from t1 where n = 1'; else exec "\$@"; fi ;;
esac
SHIM
chmod +x "$root/bin/docker"
start_cluster copy 55442
export PATH="$root/bin:$PATH" RYANOS_BACKUP_DIR="$root/backups" RYANOS_BACKUP_STATUS_DIR="$root/status" RYANOS_GUARD_MARKER="$root/guard"
for n in $(seq 1 12); do echo "create table t$n as select n, 'row ' || n as body from generate_series(1, $n * 10) n;"; done | "$bin/psql" -q -h 127.0.0.1 -p 55441 -U ryanos -d ryanos
count() { find "$root/backups" -name 'ryanos-nightly-*.dump' | wc -l; }
fail() { echo "FAIL: $1" >&2; exit 1; }

bash "$script" >/dev/null
[ "$(count)" = 1 ] || fail 'first backup missing'
grep -q '"ok":true' "$root/status/status.json" && grep -q '"rows":780' "$root/status/status.json" || fail 'status after success'
python3 -m json.tool "$root/status/status.json" >/dev/null || fail 'status is not JSON'
(cd "$root/backups" && sha256sum -c --quiet ./*.sha256) || fail 'checksum'
[ "$(stat -c %a "$root/backups"/ryanos-nightly-*.dump)" = 600 ] || fail 'backup is readable by others'

# A restore that loses a row must fail, keep nothing new and leave the earlier backup alone.
sleep 1; touch "$root/lose-a-row"
if bash "$script" >/dev/null 2>&1; then fail 'bad restore was accepted'; fi
rm "$root/lose-a-row"
[ "$(count)" = 1 ] || fail 'bad backup was kept'
grep -q '"ok":false' "$root/status/status.json" && grep -q '"lastGoodAt"' "$root/status/status.json" || fail 'status after failure'
[ -z "$(find "$root/backups" -name '.work.*')" ] || fail 'work files left behind'

touch "$root/guard"
if bash "$script" >/dev/null 2>&1; then fail 'ran while the Docker guard was tripped'; fi
rm "$root/guard"

# Two years of nightly files thin out to daily, weekly and monthly ones; other files are never touched.
for day in $(seq 1 730); do touch "$root/backups/ryanos-nightly-$(date -u -d "$day days ago" +%Y%m%d)T033000Z.dump"; done
touch "$root/backups/pre-deploy.dump" "$root/backups/notes.txt"
sleep 1; bash "$script" >/dev/null
kept="$(count)"
[ "$kept" -ge 24 ] && [ "$kept" -le 34 ] || fail "kept $kept"
[ -e "$root/backups/pre-deploy.dump" ] && [ -e "$root/backups/notes.txt" ] || fail 'removed a file it did not make'
echo "Backup tests passed (kept $kept of 732)."
