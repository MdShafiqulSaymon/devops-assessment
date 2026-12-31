"""Application settings, read only from environment variables."""

from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    """Invalid values raise at startup, so a bad deploy fails fast."""

    port: int = Field(default=8080, ge=1, le=65535)
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    environment: str = "local"
    # Set by the image build, so the running version always matches the image tag.
    app_version: str = "0.0.0-dev"
    # Seconds to let running requests finish after SIGTERM. Keep it below the grace
    # period of the platform, which sends SIGKILL when that period ends.
    shutdown_timeout: int = Field(default=20, ge=1)
    # Adds /debug/error, which always fails. For testing dashboards and alerts only.
    debug_routes: bool = False
