/** Prometheus metrics. */

import { Counter, Histogram, Registry, collectDefaultMetrics } from "prom-client";

/** Each app owns a registry, so tests do not share counters. */
export function createMetrics() {
  const registry = new Registry();
  const registers = [registry];
  // Memory, CPU, garbage collection and event loop of this process.
  collectDefaultMetrics({ register: registry });

  const requests = new Counter({
    name: "http_requests_total",
    help: "HTTP requests handled.",
    labelNames: ["method", "path", "status"],
    registers,
  });
  const errors = new Counter({
    name: "http_request_errors_total",
    help: "HTTP requests that ended in a 5xx response.",
    labelNames: ["method", "path"],
    registers,
  });
  const latency = new Histogram({
    name: "http_request_duration_seconds",
    help: "Time taken to handle an HTTP request.",
    labelNames: ["method", "path"],
    registers,
  });

  function observe(method, path, status, seconds) {
    requests.inc({ method, path, status });
    latency.observe({ method, path }, seconds);
    if (status >= 500) errors.inc({ method, path });
  }

  return { registry, observe };
}
