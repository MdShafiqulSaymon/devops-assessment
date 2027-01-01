"""HTTP application."""

from fastapi import FastAPI, Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest

from app.config import Settings
from app.metrics import Metrics
from app.middleware import RequestTelemetryMiddleware


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the app. Tests pass their own settings instead of changing the environment."""
    settings = settings or Settings()
    metrics = Metrics()
    app = FastAPI(title="DevOps Assessment", version=settings.app_version)
    app.add_middleware(RequestTelemetryMiddleware, metrics=metrics)

    @app.get("/")
    async def root() -> dict[str, str]:
        return {
            "message": "Hello from DevOps Task!",
            "status": "running",
            "version": settings.app_version,
        }

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "healthy"}

    @app.get("/metrics")
    async def prometheus_metrics() -> Response:
        return Response(generate_latest(metrics.registry), media_type=CONTENT_TYPE_LATEST)

    if settings.debug_routes:

        @app.get("/debug/error")
        async def debug_error() -> None:
            raise RuntimeError("Simulated failure from /debug/error")

    return app
