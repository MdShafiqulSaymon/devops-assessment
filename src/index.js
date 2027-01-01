/** Entry point: node src/index.js */

import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createLogger } from "./logger.js";
import { startServer } from "./server.js";

const config = loadConfig();
const logger = createLogger(config.logLevel);

// After an unexpected error the state is unknown, so log it and let the platform restart us.
process.on("uncaughtException", (error) => {
  logger.critical("uncaught exception", { error });
  process.exit(1);
});

startServer(createApp(config, logger), config, logger);
