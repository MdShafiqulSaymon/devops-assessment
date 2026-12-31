import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


@pytest.fixture
def app() -> FastAPI:
    return create_app(Settings(app_version="1.2.3"))


@pytest.fixture
def client(app: FastAPI) -> TestClient:
    # Return a 500 like a real server does, instead of re-raising inside the test.
    return TestClient(app, raise_server_exceptions=False)
