"""Runs a real server process, because signals cannot be tested with TestClient."""

import json
import signal
import socket
import subprocess
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

SERVER = """
import asyncio
from app.__main__ import serve
from app.config import Settings
from app.main import create_app

settings = Settings()
app = create_app(settings)

@app.get("/slow")
async def slow():
    print('{"message": "slow started"}', flush=True)
    await asyncio.sleep(1)
    return {"done": True}

serve(app, settings)
"""


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def fetch(url: str) -> tuple[int, bytes]:
    with urllib.request.urlopen(url, timeout=10) as response:  # noqa: S310
        return response.status, response.read()


def wait_until_listening(port: int) -> None:
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)) == 0:
                return
        time.sleep(0.05)
    raise AssertionError("server did not start")


def test_sigterm_finishes_running_request():
    port = free_port()
    server = subprocess.Popen(  # noqa: S603
        [sys.executable, "-c", SERVER],
        env={"PORT": str(port), "ENVIRONMENT": "test"},
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    try:
        wait_until_listening(port)
        with ThreadPoolExecutor() as pool:
            request = pool.submit(fetch, f"http://127.0.0.1:{port}/slow")
            lines = []
            while "slow started" not in (line := server.stdout.readline()):
                assert line, "server exited early"
                lines.append(line)
            server.send_signal(signal.SIGTERM)
            assert request.result() == (200, b'{"done":true}')
        rest, _ = server.communicate(timeout=10)
    finally:
        server.kill()

    # Uvicorn re-raises the signal after a clean shutdown.
    assert server.returncode in (0, -signal.SIGTERM)
    entries = [json.loads(line) for line in lines + rest.splitlines()]
    assert entries[0]["environment"] == "test"
    assert any(entry.get("path") == "/slow" and entry["status"] == 200 for entry in entries)
