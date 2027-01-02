#!/usr/bin/env bash
#
# Checks CPU, memory, disk and load, and appends the result to health_log.txt.

set -euo pipefail
export LC_ALL=C # same number format on every server

cpu_limit=90
mem_limit=85
disk_limit=80
readonly CRITICAL_LIMIT=95
readonly LOG_FILE=${HEALTH_LOG_FILE:-health_log.txt}
readonly MAX_LOG_BYTES=1048576 # 1 MB
readonly OLD_LOGS=5
json=false

status=0 # 0 healthy, 1 warning, 2 critical
alerts=()

usage() {
  cat <<EOF
Usage: ${0##*/} [--cpu PERCENT] [--mem PERCENT] [--disk PERCENT] [--json]

Checks CPU, memory, disk and load, and appends the result to health_log.txt.

  --cpu PERCENT    Warn above this CPU usage (default: $cpu_limit)
  --mem PERCENT    Warn above this memory usage (default: $mem_limit)
  --disk PERCENT   Warn above this usage of any filesystem (default: $disk_limit)
  --json           Write the entry as JSON
  --help           Show this help

Set HEALTH_LOG_FILE to use another log file.

Exit codes: 0 healthy, 1 warning, 2 critical (above $CRITICAL_LIMIT%), 3 wrong option
EOF
}

fail() {
  echo "$1, see --help" >&2
  exit 3
}

percent() { # option value
  [[ ${2:-} =~ ^[1-9][0-9]?$|^100$ ]] || fail "$1 needs a number from 1 to 100"
  echo "$2"
}

# /proc/stat counts since boot, so the current usage is the difference of two samples.
# Five seconds apart, so a short spike does not cause a warning.
cpu_usage() {
  { grep '^cpu ' /proc/stat; sleep 5; grep '^cpu ' /proc/stat; } | awk '
    { total = 0; for (i = 2; i <= 9; i++) total += $i; idle = $5 + $6 }
    NR == 1 { first_total = total; first_idle = idle }
    END { printf "%d", 100 * (1 - (idle - first_idle) / (total - first_total)) }'
}

mem_usage() {
  awk '/^MemTotal:/ { total = $2 } /^MemAvailable:/ { free = $2 }
    END { printf "%d", 100 * (total - free) / total }' /proc/meminfo
}

# One "percent mountpoint" per line. Skips snap and ISO images, which are always full.
# df fails if this user cannot read one of the mounts, but still prints the others.
disk_usage() {
  { df --output=pcent,target -x squashfs -x iso9660 -x overlay -x devtmpfs -x efivarfs 2>/dev/null || true; } |
    awk 'NR > 1 && $1 != "-" { sub("%", ""); sub("^ *", ""); print }'
}

# One "pid memory_mb name" per line.
top_processes() {
  ps -eo pid=,rss=,comm= --sort=-rss | awk 'NR <= 5 { $2 = int($2 / 1024); print }'
}

check() { # name value limit
  if (($2 > CRITICAL_LIMIT)); then
    alerts+=("[CRITICAL] $1 is at $2% (limit $CRITICAL_LIMIT%)")
    status=2
  elif (($2 > $3)); then
    alerts+=("[WARNING] $1 is at $2% (limit $3%)")
    ((status == 2)) || status=1
  fi
}

# Puts text in double quotes for JSON.
quote() {
  local text=${1//\\/\\\\}
  echo "\"${text//\"/\\\"}\""
}

# Joins its arguments with commas.
join() {
  local IFS=,
  echo "$*"
}

rotate_log() {
  [[ -f $LOG_FILE ]] && (($(stat -c %s "$LOG_FILE") >= MAX_LOG_BYTES)) || return 0
  for ((i = OLD_LOGS - 1; i >= 1; i--)); do
    [[ ! -f $LOG_FILE.$i ]] || mv "$LOG_FILE.$i" "$LOG_FILE.$((i + 1))"
  done
  mv "$LOG_FILE" "$LOG_FILE.1"
}

while (($# > 0)); do
  case $1 in
    --cpu) cpu_limit=$(percent "$@"); shift 2 ;;
    --mem) mem_limit=$(percent "$@"); shift 2 ;;
    --disk) disk_limit=$(percent "$@"); shift 2 ;;
    --json) json=true; shift ;;
    --help) usage; exit 0 ;;
    *) fail "unknown option $1" ;;
  esac
done

timestamp=$(date --utc +%Y-%m-%dT%H:%M:%SZ)
read -r load1 load5 load15 _ </proc/loadavg
cpu=$(cpu_usage)
mem=$(mem_usage)
disks=$(disk_usage)
processes=$(top_processes)

check "CPU usage" "$cpu" "$cpu_limit"
check "Memory usage" "$mem" "$mem_limit"
while read -r used mount; do
  check "Disk usage of $mount" "$used" "$disk_limit"
done <<<"$disks"

names=(healthy warning critical)
if [[ $json == true ]]; then
  disk_items=()
  while read -r used mount; do
    disk_items+=("{\"mount\":$(quote "$mount"),\"percent\":$used}")
  done <<<"$disks"

  process_items=()
  while read -r pid memory name; do
    process_items+=("{\"pid\":$pid,\"memory_mb\":$memory,\"name\":$(quote "$name")}")
  done <<<"$processes"

  alert_items=()
  for alert in "${alerts[@]}"; do
    alert_items+=("$(quote "$alert")")
  done

  entry="{\"timestamp\":\"$timestamp\",\"status\":\"${names[status]}\""
  entry+=",\"cpu_percent\":$cpu,\"memory_percent\":$mem,\"load\":[$load1,$load5,$load15]"
  entry+=",\"disks\":[$(join "${disk_items[@]}")]"
  entry+=",\"top_processes\":[$(join "${process_items[@]}")]"
  entry+=",\"alerts\":[$(join "${alert_items[@]}")]}"
else
  entry="$timestamp status=${names[status]} cpu=$cpu% memory=$mem% load=$load1,$load5,$load15
Disks (used %, mount):
$disks
Top processes (pid, memory MB, name):
$processes"
  ((status == 0)) || entry+=$'\n'$(printf '%s\n' "${alerts[@]}")
fi

rotate_log
echo "$entry" | tee -a "$LOG_FILE"
# Also to stderr with --json, where the alerts are easy to miss.
[[ $json == false || $status == 0 ]] || printf '%s\n' "${alerts[@]}" >&2
exit "$status"
