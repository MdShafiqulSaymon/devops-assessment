from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def test_debug_route_is_disabled_by_default(client):
    assert client.get("/debug/error").status_code == 404


def test_debug_route_fails_when_enabled():
    app = create_app(Settings(debug_routes=True))
    client = TestClient(app, raise_server_exceptions=False)

    assert client.get("/debug/error").status_code == 500
