"""Runs the real script with fake commands and /proc files.

Results must not depend on how busy the machine is.
"""

import json
import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parent.parent / "scripts" / "system_health.sh"

PROCESSES = "\n".join(f"{pid} root {pid * 1024} proc {pid}" for pid in range(9, 1, -1))


@pytest.fixture
def run(tmp_path):
    def fake(name: str, body: str) -> None:
        path = tmp_path / "bin" / name
        path.parent.mkdir(exist_ok=True)
        path.write_text(f"#!/bin/sh\n{body}\n")
        path.chmod(0o755)

    def run_script(*args: str, cpu: int = 10, mem: int = 20, disk: int = 50, mount: str = "/"):
        proc = tmp_path / "proc"
        proc.mkdir(exist_ok=True)
        (proc / "stat").write_text("cpu  0 0 0 0 0 0 0 0 0 0\n")
        (proc / "stat.later").write_text(f"cpu  {cpu} 0 0 {100 - cpu} 0 0 0 0 0 0\n")
        (proc / "meminfo").write_text(f"MemTotal: 100000 kB\nMemAvailable: {100 - mem}000 kB\n")
        (proc / "loadavg").write_text("0.50 0.25 0.10 1/100 1234\n")
        fake("df", f"cat <<'EOF'\nUse% Mounted on\n {disk}% {mount}\nEOF")
        fake("ps", f"cat <<'EOF'\n{PROCESSES}\nEOF")
        # Instead of waiting, moves straight to the second CPU sample.
        fake("sleep", f"cp '{proc}/stat.later' '{proc}/stat'")
        return subprocess.run(  # noqa: S603
            [str(SCRIPT), *args],
            cwd=tmp_path,
            env={
                "PATH": f"{tmp_path / 'bin'}:{os.environ['PATH']}",
                "HEALTH_PROC_DIR": str(proc),
            },
            capture_output=True,
            text=True,
            timeout=20,
        )

    return run_script


@pytest.mark.parametrize(
    ("disk", "code", "label"),
    [(80, 0, None), (81, 1, "[WARNING]"), (95, 1, "[WARNING]"), (96, 2, "[CRITICAL]")],
)
def test_exit_code_follows_disk_usage(run, disk, code, label):
    result = run(disk=disk)

    assert result.returncode == code
    assert result.stderr == (
        f"{label} Disk usage of / is at {disk}% (limit {80 if code == 1 else 95}%)\n"
        if label
        else ""
    )


def test_thresholds_are_configurable(run):
    assert run("--disk", "40", disk=50).returncode == 1
    assert run("--critical", "45", disk=50).returncode == 2


@pytest.mark.parametrize(
    ("usage", "code", "message"),
    [
        ({"cpu": 90, "mem": 85}, 0, ""),
        ({"cpu": 91}, 1, "[WARNING] CPU usage is at 91% (limit 90%)\n"),
        ({"cpu": 96}, 2, "[CRITICAL] CPU usage is at 96% (limit 95%)\n"),
        ({"mem": 86}, 1, "[WARNING] Memory usage is at 86% (limit 85%)\n"),
    ],
)
def test_cpu_and_memory_thresholds(run, usage, code, message):
    result = run(**usage)

    assert result.returncode == code
    assert result.stderr == message


def test_json_is_valid_and_logged(run, tmp_path):
    result = run("--json", disk=90, mount='/mnt/my "data"')

    entry = json.loads(result.stdout)
    assert entry["status"] == "warning"
    assert entry["disks"] == [{"mount": '/mnt/my "data"', "percent": 90}]
    assert [p["name"] for p in entry["top_processes"]] == [f"proc {n}" for n in range(9, 4, -1)]
    assert len(entry["alerts"]) == 1
    assert (tmp_path / "health_log.txt").read_text() == result.stdout


def test_entries_are_appended(run, tmp_path):
    run()
    run()

    assert (tmp_path / "health_log.txt").read_text().count("status=healthy") == 2


def test_log_is_rotated_and_old_logs_are_removed(run, tmp_path):
    log = tmp_path / "health_log.txt"
    for marker in ("first", "second", "third"):
        log.write_text(marker + "x" * 1024)
        run("--max-size-kb", "1", "--keep", "2")

    assert "status=healthy" in log.read_text()
    assert (tmp_path / "health_log.txt.1").read_text().startswith("third")
    assert (tmp_path / "health_log.txt.2").read_text().startswith("second")
    assert not (tmp_path / "health_log.txt.3").exists()


@pytest.mark.parametrize(
    "args",
    [["--disk", "abc"], ["--disk", "101"], ["--cpu"], ["--nope"], ["--log-file", "/nope/log"]],
)
def test_bad_usage_exits_with_3(run, args):
    result = run(*args)

    assert result.returncode == 3
    assert result.stderr


def test_help(run):
    result = run("--help")

    assert result.returncode == 0
    assert "Usage: system_health.sh" in result.stdout
