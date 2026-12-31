"""Records one metric sample and one log line for every request."""

import logging
import time

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.metrics import Metrics

logger = logging.getLogger("app.request")

KNOWN_METHODS = frozenset({"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"})
# Called every few seconds by probes and Prometheus, so successes are only logged at DEBUG.
PROBE_ROUTES = frozenset({"/health", "/metrics"})


class RequestTelemetryMiddleware:
    def __init__(self, app: ASGIApp, metrics: Metrics) -> None:
        self.app = app
        self.metrics = metrics

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        # Stays 500 if the handler raises before a response starts.
        status = 500

        async def send_and_capture_status(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        start = time.perf_counter()
        try:
            await self.app(scope, receive, send_and_capture_status)
        finally:
            duration = time.perf_counter() - start
            route = route_label(scope)
            self.metrics.observe(method_label(scope), route, status, duration)
            log_request(scope, route, status, duration)


def method_label(scope: Scope) -> str:
    return scope["method"] if scope["method"] in KNOWN_METHODS else "OTHER"


def route_label(scope: Scope) -> str:
    """Use the route template, never the raw URL.

    Raw URLs are chosen by the client, so each one could create a new time series.
    """
    return getattr(scope.get("route"), "path", "unmatched")


def log_request(scope: Scope, route: str, status: int, duration: float) -> None:
    if status >= 500:
        level = logging.ERROR
    elif status >= 400:
        level = logging.WARNING
    elif route in PROBE_ROUTES:
        level = logging.DEBUG
    else:
        level = logging.INFO

    # The query string is left out because it can carry tokens or personal data.
    fields = {
        "method": scope["method"],
        "path": scope["path"],
        "route": route,
        "status": status,
        "duration_ms": round(duration * 1000, 2),
    }
    logger.log(level, "request completed", extra={"fields": fields})
