/** The real server plus a slow route. Started as its own process by shutdown.test.js. */

import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createLogger } from "../src/logger.js";
import { startServer } from "../src/server.js";

// Port 0 lets the system choose a free port. The app itself does not allow it.
const config = { ...loadConfig(), port: 0 };
const logger = createLogger(config.logLevel);

const app = createApp(config, logger, (server) => {
  server.get("/slow", (req, res) => {
    logger.info("slow started");
    setTimeout(() => res.json({ done: true }), Number(req.query.ms));
  });
});
startServer(app, config, logger);
