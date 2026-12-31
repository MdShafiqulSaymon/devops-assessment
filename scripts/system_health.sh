#!/usr/bin/env bash
#
# Checks CPU, memory, disk and load, and appends the result to a log file.
# Run with --help for options and exit codes.

set -euo pipefail

# Numbers and command output must not depend on the language of the server.
export LC_ALL=C
umask 027

readonly EXIT_HEALTHY=0 EXIT_WARNING=1 EXIT_CRITICAL=2 EXIT_ERROR=3

# Long enough that a short spike does not raise an alert.
readonly CPU_SAMPLE_SECONDS=5

# Can point to a mounted host /proc when running in a container, and to test data.
readonly PROC_DIR=${HEALTH_PROC_DIR:-/proc}

cpu_limit=90
mem_limit=85
disk_limit=80
critical_limit=95
log_file=${HEALTH_LOG_FILE:-health_log.txt}
max_size_kb=1024
keep=5
json=false

status=$EXIT_HEALTHY
alerts=()

usage() {
  cat <<EOF
Usage: ${0##*/} [options]

Checks CPU, memory, disk and load, and appends the result to a log file.

Options:
  --cpu PERCENT        Warn when CPU usage is above PERCENT (default: $cpu_limit)
  --mem PERCENT        Warn when memory usage is above PERCENT (default: $mem_limit)
  --disk PERCENT       Warn when any filesystem is above PERCENT (default: $disk_limit)
  --critical PERCENT   Critical when any of these is above PERCENT (default: $critical_limit)
  --json               Write the entry as one line of JSON instead of text
  --log-file PATH      Log file (default: \$HEALTH_LOG_FILE or health_log.txt)
  --max-size-kb KB     Rotate the log when it reaches this size (default: $max_size_kb)
  --keep COUNT         Number of rotated logs to keep (default: $keep)
  -h, --help           Show this help

The entry goes to stdout and the log file. Alerts also go to stderr.

Exit codes:
  0  healthy
  1  warning: a threshold was exceeded
  2  critical: the critical threshold was exceeded
  3  the check could not run, for example because of a wrong option
EOF
}

die() {
  printf '%s: %s\n' "${0##*/}" "$1" >&2
  exit "$EXIT_ERROR"
}

require_number() { # option value min max
  if ! [[ $2 =~ ^(0|[1-9][0-9]{0,8})$ ]] || (($2 < $3 || $2 > $4)); then
    die "$1 needs a whole number from $3 to $4, got '$2'"
  fi
}

parse_args() {
  while (($# > 0)); do
    case $1 in
      -h | --help)
        usage
        exit 0
        ;;
      --json)
        json=true
        shift
        continue
        ;;
      --cpu | --mem | --disk | --critical | --log-file | --max-size-kb | --keep) ;;
      *) die "unknown option '$1', see --help" ;;
    esac

    (($# >= 2)) || die "$1 needs a value"
    case $1 in
      --cpu) require_number "$1" "$2" 1 100 && cpu_limit=$2 ;;
      --mem) require_number "$1" "$2" 1 100 && mem_limit=$2 ;;
      --disk) require_number "$1" "$2" 1 100 && disk_limit=$2 ;;
      --critical) require_number "$1" "$2" 1 100 && critical_limit=$2 ;;
      --max-size-kb) require_number "$1" "$2" 1 1048576 && max_size_kb=$2 ;;
      --keep) require_number "$1" "$2" 1 100 && keep=$2 ;;
      --log-file)
        [[ -n $2 ]] || die "--log-file needs a path"
        log_file=$2
        ;;
    esac
    shift 2
  done
}

# Prints "busy total" in clock ticks since boot. Waiting for disk counts as idle.
cpu_ticks() {
  awk '/^cpu / { total = 0; for (i = 2; i <= 9; i++) total += $i; print total - $5 - $6, total }' \
    "$PROC_DIR/stat"
}

# The stat file only has totals since boot, so current usage needs two samples.
cpu_percent() {
  local busy1 total1 busy2 total2
  read -r busy1 total1 < <(cpu_ticks)
  sleep "$CPU_SAMPLE_SECONDS"
  read -r busy2 total2 < <(cpu_ticks)
  local elapsed=$((total2 - total1))
  ((elapsed > 0)) || elapsed=1
  echo $((100 * (busy2 - busy1) / elapsed))
}

# MemAvailable, unlike MemFree, includes cache that the kernel can give back.
mem_usage() {
  awk '/^MemTotal:/ { total = $2 } /^MemAvailable:/ { available = $2 }
    END {
      if (!total) exit 1
      used = total - available
      printf "%d %d %d\n", 100 * used / total, used / 1024, total / 1024
    }' "$PROC_DIR/meminfo"
}

# Prints "percent mountpoint" for each filesystem. The excluded types are always
# full by design or repeat the disk below them. The time limit protects against a
# network mount that hangs. df also fails when it cannot read a single mount, so
# its exit code is ignored and the caller checks for empty output.
disk_usage() {
  { timeout 10 df --output=pcent,target \
    -x squashfs -x iso9660 -x overlay -x efivarfs -x devtmpfs 2>/dev/null || true; } |
    awk 'NR > 1 && $1 ~ /^[0-9]+%$/ { sub(/^ */, ""); sub(/%/, ""); print }'
}

# Prints "pid user rss_kb name". Only the name, because arguments can hold passwords.
top_processes() {
  ps -eo pid=,user:32=,rss=,comm= --sort=-rss | awk 'NR <= 5'
}

check() { # label value limit
  if (($2 > critical_limit)); then
    alerts+=("[CRITICAL] $1 is at $2% (limit $critical_limit%)")
    status=$EXIT_CRITICAL
  elif (($2 > $3)); then
    alerts+=("[WARNING] $1 is at $2% (limit $3%)")
    ((status >= EXIT_WARNING)) || status=$EXIT_WARNING
  fi
}

json_string() {
  local text=${1//\\/\\\\}
  text=${text//\"/\\\"}
  printf '"%s"' "${text//[[:cntrl:]]/ }"
}

json_list() { # items that are already JSON
  local IFS=,
  printf '[%s]' "$*"
}

rotate_log() {
  [[ -f $log_file ]] || return 0
  local size
  size=$(stat --format=%s -- "$log_file")
  ((size >= max_size_kb * 1024)) || return 0

  local i
  for ((i = keep - 1; i >= 1; i--)); do
    [[ ! -f $log_file.$i ]] || mv -f -- "$log_file.$i" "$log_file.$((i + 1))"
  done
  mv -f -- "$log_file" "$log_file.1"
}

write_log() { # entry
  # The lock stops two runs from rotating or writing at the same time.
  {
    flock --wait 10 9 || die "another run holds the lock on $log_file"
    rotate_log
    printf '%s\n' "$1" >>"$log_file"
  } 9>>"$log_file.lock"
}

main() {
  parse_args "$@"
  : 2>/dev/null >>"$log_file" || die "cannot write to $log_file"

  local timestamp host load1 load5 load15 cpu mem mem_used mem_total cores
  timestamp=$(date --utc +%Y-%m-%dT%H:%M:%SZ)
  host=$(uname -n)
  cores=$(nproc)
  read -r load1 load5 load15 _ <"$PROC_DIR/loadavg"
  cpu=$(cpu_percent)
  read -r mem mem_used mem_total < <(mem_usage) || die "cannot read memory usage"

  local disks processes
  disks=$(disk_usage)
  [[ -n $disks ]] || die "cannot read disk usage"
  processes=$(top_processes)

  check "CPU usage" "$cpu" "$cpu_limit"
  check "Memory usage" "$mem" "$mem_limit"

  local percent mount pid user rss name
  local disk_text="" disk_json=() process_text="" process_json=() alert_json=()
  while read -r percent mount; do
    check "Disk usage of $mount" "$percent" "$disk_limit"
    disk_text+=$(printf '\n  %3d%%  %s' "$percent" "$mount")
    disk_json+=("{\"mount\":$(json_string "$mount"),\"percent\":$percent}")
  done <<<"$disks"
  while read -r pid user rss name; do
    process_text+=$(printf '\n  %7d  %-16s %6d MB  %s' "$pid" "$user" "$((rss / 1024))" "$name")
    process_json+=("{\"pid\":$pid,\"user\":$(json_string "$user"),\"rss_mb\":$((rss / 1024)),\"name\":$(json_string "$name")}")
  done <<<"$processes"

  local status_names=(healthy warning critical) alert entry
  if [[ $json == true ]]; then
    for alert in "${alerts[@]}"; do
      alert_json+=("$(json_string "$alert")")
    done
    entry=$(printf '{"timestamp":"%s","host":%s,"status":"%s","cpu_percent":%d,"memory":{"percent":%d,"used_mb":%d,"total_mb":%d},"load":{"1m":%s,"5m":%s,"15m":%s,"cores":%d},"disks":%s,"top_processes":%s,"alerts":%s}' \
      "$timestamp" "$(json_string "$host")" "${status_names[status]}" "$cpu" \
      "$mem" "$mem_used" "$mem_total" "$load1" "$load5" "$load15" "$cores" \
      "$(json_list "${disk_json[@]}")" "$(json_list "${process_json[@]}")" \
      "$(json_list "${alert_json[@]}")")
  else
    entry="=== $timestamp $host status=${status_names[status]} ===
CPU:    $cpu%
Memory: $mem% ($mem_used of $mem_total MB)
Load:   $load1 $load5 $load15 ($cores cores)
Disks:$disk_text
Top processes by memory:$process_text"
    for alert in "${alerts[@]}"; do
      entry+=$'\n'$alert
    done
  fi

  printf '%s\n' "$entry"
  for alert in "${alerts[@]}"; do
    printf '%s\n' "$alert" >&2
  done
  write_log "$entry"
  exit "$status"
}

main "$@"
