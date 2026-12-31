"""Entry point: python -m app"""

import logging

import uvicorn
from fastapi import FastAPI

from app.config import Settings
from app.logs import configure_logging
from app.main import create_app

logger = logging.getLogger("app")


def serve(app: FastAPI, settings: Settings) -> None:
    """Run until SIGTERM or SIGINT, then finish running requests and exit."""
    configure_logging(settings.log_level)
    logger.info(
        "starting",
        extra={
            "fields": {
                "environment": settings.environment,
                "version": settings.app_version,
                "port": settings.port,
            }
        },
    )
    uvicorn.run(
        app,
        host="0.0.0.0",  # noqa: S104 - a container must listen on all its interfaces
        port=settings.port,
        log_config=None,  # keep our JSON logging
        access_log=False,  # the middleware logs requests
        timeout_graceful_shutdown=settings.shutdown_timeout,
    )
    logger.info("stopped")


if __name__ == "__main__":
    settings = Settings()
    serve(create_app(settings), settings)
