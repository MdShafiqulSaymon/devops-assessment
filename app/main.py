"""HTTP application."""

from fastapi import FastAPI

from app.config import Settings


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the app. Tests pass their own settings instead of changing the environment."""
    settings = settings or Settings()
    app = FastAPI(title="DevOps Assessment", version=settings.app_version)

    @app.get("/")
    async def root() -> dict[str, str]:
        return {
            "message": "Hello from DevOps Task!",
            "status": "running",
            "version": settings.app_version,
        }

    return app
