#!/usr/bin/env bash
# Read-only hardware diagnostics; output is private to the invoking operator.
set -eu
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
if [ "$(id -u)" != 0 ] || [ -z "${SUDO_USER:-}" ]; then
  echo 'Run with sudo from your normal Lenovo account.' >&2
  exit 1
fi
umask 077
out="$(mktemp -d /var/tmp/ryanos-storage-evidence.XXXXXX)"
journalctl -b -1 -k --no-pager > "$out/previous-kernel.log"
journalctl -b 0 -k --no-pager > "$out/current-kernel.log"
if [ -r /sys/firmware/acpi/tables/data/BERT ]; then
  cp /sys/firmware/acpi/tables/data/BERT "$out/bert.bin"
fi
if command -v smartctl >/dev/null; then
  timeout 45 smartctl -x /dev/nvme0n1 > "$out/nvme-health.txt" 2>&1 || true
else
  echo 'smartctl missing: install smartmontools and rerun.' > "$out/nvme-health.txt"
fi
ls -lt /var/lib/server-crash-evidence/boot > "$out/boot-evidence-list.txt" 2>&1 || true
chown -R "$SUDO_USER:$(id -gn "$SUDO_USER")" "$out"
printf 'Evidence directory: %s\n' "$out"
cat "$out/nvme-health.txt"
