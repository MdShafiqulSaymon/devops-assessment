from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def test_root_returns_expected_payload():
    client = TestClient(create_app(Settings(app_version="1.2.3")))

    response = client.get("/")

    assert response.status_code == 200
    assert response.json() == {
        "message": "Hello from DevOps Task!",
        "status": "running",
        "version": "1.2.3",
    }
