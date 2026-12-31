import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from app.healthcheck import is_healthy


@pytest.fixture
def server_with_status():
    servers = []

    def start(status: int) -> int:
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(status)
                self.end_headers()

            def log_message(self, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        servers.append(server)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        return server.server_port

    yield start
    for server in servers:
        server.shutdown()
        server.server_close()


@pytest.mark.parametrize(("status", "healthy"), [(200, True), (503, False)])
def test_result_follows_response_status(server_with_status, status, healthy):
    assert is_healthy(server_with_status(status)) is healthy


def test_unreachable_app_is_unhealthy():
    # Port 1 is reserved and nothing listens on it.
    assert is_healthy(1) is False
