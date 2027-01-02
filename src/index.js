/** Starts the server, and stops it without dropping requests. */

import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createLogger } from "./logger.js";

// Less than the 30 seconds that Docker Compose and Kubernetes wait before they kill the app.
const SHUTDOWN_TIMEOUT_MS = 20_000;

const config = loadConfig();
const log = createLogger(config.logLevel);

const server = createApp(config, log).listen(config.port, (error) => {
  if (error) throw error;
  log("info", "started", {
    port: config.port,
    environment: config.environment,
    version: config.version,
  });
});

process.once("SIGTERM", () => {
  log("info", "stopping");
  setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();

  // Takes no new connections and waits for running requests.
  server.close(() => {
    log("info", "stopped");
    process.exit(0);
  });
  // close() does not end reused connections that were busy when it was called.
  setInterval(() => server.closeIdleConnections(), 100);
});
