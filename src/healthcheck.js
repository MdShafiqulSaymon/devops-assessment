/**
 * Container health check: node src/healthcheck.js
 *
 * The final image has no shell or curl, so Node makes the request itself.
 */

import { loadConfig } from "./config.js";

export async function isHealthy(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, {
      signal: AbortSignal.timeout(2000),
    });
    return response.ok;
  } catch {
    return false; // refused connection or timeout
  }
}

if (import.meta.main) {
  process.exitCode = (await isHealthy(loadConfig().port)) ? 0 : 1;
}
