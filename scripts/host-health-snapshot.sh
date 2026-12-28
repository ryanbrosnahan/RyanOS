#!/usr/bin/env bash
# Passive snapshots in the persistent journal; never restart host services.
set -eu
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
printf 'snapshot_time=%s boot_id=%s\n' "$(date --iso-8601=seconds)" "$(cat /proc/sys/kernel/random/boot_id)"
printf 'load='; cat /proc/loadavg
grep -E '^(MemAvailable|SwapFree|SwapTotal):' /proc/meminfo
for resource in cpu memory io; do
  if [ -r "/proc/pressure/$resource" ]; then
    printf 'pressure_%s ' "$resource"
    cat "/proc/pressure/$resource"
  fi
done
for sensor in /sys/class/thermal/thermal_zone*/temp; do
  [ -r "$sensor" ] || continue
  printf 'temperature %s=' "$sensor"
  cat "$sensor" 2>/dev/null || true
done
timeout 3 ip -brief link || true
if [ -e /run/docker-churn-guard.tripped ]; then
  echo 'churn_guard=tripped'
else
  echo 'churn_guard=clear'
fi
for unit in docker.service NetworkManager.service tailscaled.service docker-churn-guard.timer; do
  printf 'unit=%s ' "$unit"
  timeout 3 systemctl is-active "$unit" || true
done
if [ -d /sys/class/watchdog/watchdog0 ]; then
  for field in identity state timeout timeleft bootstatus; do
    path="/sys/class/watchdog/watchdog0/$field"
    if [ -r "$path" ]; then
      printf 'watchdog_%s=%s\n' "$field" "$(cat "$path" 2>/dev/null || true)"
    fi
  done
else
  echo 'watchdog_device=missing'
fi
if timeout 6 curl --silent --fail --max-time 5 --output /dev/null http://127.0.0.1:3100/api/health; then
  echo 'ryanos_health=ok'
else
  echo 'ryanos_health=failed'
fi
timeout 3 df -P / || true
