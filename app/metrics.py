"""Prometheus metrics and the middleware that records them."""

import time

from prometheus_client import (
    CollectorRegistry,
    Counter,
    GCCollector,
    Histogram,
    PlatformCollector,
    ProcessCollector,
)
from starlette.types import ASGIApp, Message, Receive, Scope, Send

KNOWN_METHODS = frozenset({"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"})


class Metrics:
    """Each app owns a registry, so tests do not share counters."""

    def __init__(self) -> None:
        self.registry = CollectorRegistry()
        ProcessCollector(registry=self.registry)
        PlatformCollector(registry=self.registry)
        GCCollector(registry=self.registry)

        self.requests = Counter(
            "http_requests_total",
            "HTTP requests handled.",
            ["method", "path", "status"],
            registry=self.registry,
        )
        self.errors = Counter(
            "http_request_errors_total",
            "HTTP requests that ended in a 5xx response.",
            ["method", "path"],
            registry=self.registry,
        )
        self.latency = Histogram(
            "http_request_duration_seconds",
            "Time taken to handle an HTTP request.",
            ["method", "path"],
            registry=self.registry,
        )

    def observe(self, method: str, path: str, status: int, duration: float) -> None:
        self.requests.labels(method, path, str(status)).inc()
        self.latency.labels(method, path).observe(duration)
        if status >= 500:
            self.errors.labels(method, path).inc()


class MetricsMiddleware:
    """Records every request, including ones that raise."""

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
            self.metrics.observe(method_label(scope), path_label(scope), status, duration)


def method_label(scope: Scope) -> str:
    return scope["method"] if scope["method"] in KNOWN_METHODS else "OTHER"


def path_label(scope: Scope) -> str:
    """Use the route template, never the raw URL.

    Raw URLs are chosen by the client, so each one could create a new time series.
    """
    return getattr(scope.get("route"), "path", "unmatched")
