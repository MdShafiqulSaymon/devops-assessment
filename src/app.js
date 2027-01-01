/** HTTP application. */

import express from "express";

import { createMetrics } from "./metrics.js";
import { requestTelemetry } from "./telemetry.js";

/** Tests pass addRoutes to add their own routes, such as one that fails. */
export function createApp(config, logger, addRoutes = () => {}) {
  const metrics = createMetrics();
  const app = express();
  app.disable("x-powered-by");
  app.use(requestTelemetry(metrics, logger));

  app.get("/", (req, res) => {
    res.json({
      message: "Hello from DevOps Task!",
      status: "running",
      version: config.appVersion,
    });
  });

  app.get("/health", (req, res) => {
    res.json({ status: "healthy" });
  });

  app.get("/metrics", async (req, res) => {
    res.type(metrics.registry.contentType).send(await metrics.registry.metrics());
  });

  if (config.debugRoutes) {
    app.get("/debug/error", () => {
      throw new Error("Simulated failure from /debug/error");
    });
  }

  addRoutes(app);

  app.use((req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // Express finds error handlers by their four parameters. Its own one would
  // print a stack trace over many lines and can show it to the client.
  app.use((error, req, res, next) => {
    logger.error("unhandled error", { error });
    if (res.headersSent) return next(error);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
