/** The HTTP endpoints, with metrics and one log line for every request. */

import express from "express";
import { Counter, Histogram, Registry, collectDefaultMetrics } from "prom-client";

export function createApp(config, log) {
  const registry = new Registry();
  const registers = [registry];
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

  const app = express();
  app.disable("x-powered-by");

  app.use((req, res, next) => {
    const start = performance.now();
    const { method, path } = req;

    res.on("finish", () => {
      const duration = performance.now() - start;
      const status = res.statusCode;
      // The route, not the URL: clients can send endless different URLs, and each
      // one would become a new time series in Prometheus.
      const route = req.route?.path ?? "unmatched";

      requests.inc({ method, path: route, status });
      latency.observe({ method, path: route }, duration / 1000);
      if (status >= 500) errors.inc({ method, path: route });

      log(logLevel(status, route), "request completed", {
        method,
        path, // without the query string, which can hold tokens
        route,
        status,
        duration_ms: Number(duration.toFixed(2)),
      });
    });
    next();
  });

  app.get("/", (req, res) => {
    res.json({ message: "Hello from DevOps Task!", status: "running", version: config.version });
  });

  app.get("/health", (req, res) => {
    res.json({ status: "healthy" });
  });

  app.get("/metrics", async (req, res) => {
    res.type(registry.contentType).send(await registry.metrics());
  });

  if (config.debugRoutes) {
    app.get("/debug/error", () => {
      throw new Error("Simulated failure");
    });
  }

  // Express recognises an error handler by its four parameters.
  app.use((error, req, res, next) => {
    log("error", "unhandled error", { exception: error.stack });
    if (res.headersSent) return next(error);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}

function logLevel(status, route) {
  if (status >= 500) return "error";
  if (status >= 400) return "warning";
  // Called every few seconds by health checks and Prometheus.
  return route === "/health" || route === "/metrics" ? "debug" : "info";
}
