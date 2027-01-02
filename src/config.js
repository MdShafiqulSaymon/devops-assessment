/** Reads all settings from environment variables. A wrong value stops the app at startup. */

export const LOG_LEVELS = ["debug", "info", "warning", "error"];

export function loadConfig(env = process.env) {
  const config = {
    port: Number(env.PORT ?? 8080),
    logLevel: (env.LOG_LEVEL ?? "info").toLowerCase(),
    environment: env.ENVIRONMENT ?? "local",
    // Set when the image is built, so it always matches the image tag.
    version: env.APP_VERSION ?? "0.0.0-dev",
    // Adds /debug/error, which always fails, to try out the dashboards and alerts.
    debugRoutes: env.DEBUG_ROUTES === "true",
  };
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw new Error(`PORT is not valid: ${env.PORT}`);
  }
  if (!LOG_LEVELS.includes(config.logLevel)) {
    throw new Error(`LOG_LEVEL is not valid: ${env.LOG_LEVEL}`);
  }
  return config;
}
