"""Prometheus metrics."""

from prometheus_client import (
    CollectorRegistry,
    Counter,
    GCCollector,
    Histogram,
    PlatformCollector,
    ProcessCollector,
)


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
