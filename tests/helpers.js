import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createLogger } from "../src/logger.js";

/** Starts the real app on a free port and collects its log entries. */
export async function startApp(t, { env = {}, addRoutes } = {}) {
  const lines = [];
  const logger = createLogger("DEBUG", (line) => lines.push(line));
  const app = createApp(loadConfig({ APP_VERSION: "1.2.3", ...env }), logger, addRoutes);
  const url = await listen(t, app);
  return {
    get: (path) => fetch(url + path),
    metrics: async () => (await fetch(`${url}/metrics`)).text(),
    lines,
    requests: () => lines.map(JSON.parse).filter((entry) => entry.message === "request completed"),
    url,
  };
}

/** Listens on a free port and returns the URL. Stops when the test ends. */
export function listen(t, handler) {
  return new Promise((resolve) => {
    const server = handler.listen(0, "127.0.0.1", () => {
      resolve(`http://127.0.0.1:${server.address().port}`);
    });
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
  });
}

export function addFailingRoute(app) {
  app.get("/boom", async () => {
    throw new Error("boom");
  });
}
