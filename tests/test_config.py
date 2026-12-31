import pytest
from pydantic import ValidationError

from app.config import Settings


def test_settings_are_read_from_environment(monkeypatch):
    monkeypatch.setenv("PORT", "9000")
    monkeypatch.setenv("LOG_LEVEL", "DEBUG")
    monkeypatch.setenv("ENVIRONMENT", "staging")

    settings = Settings()

    assert settings.port == 9000
    assert settings.log_level == "DEBUG"
    assert settings.environment == "staging"


def test_invalid_port_is_rejected(monkeypatch):
    monkeypatch.setenv("PORT", "70000")

    with pytest.raises(ValidationError):
        Settings()
