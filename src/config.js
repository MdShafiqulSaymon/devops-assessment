/** Application settings, read only from environment variables. */

export const LOG_LEVELS = ["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"];

/** Invalid values throw at startup, so a bad deploy fails fast. */
export function loadConfig(env = process.env) {
  return {
    port: integer(env, "PORT", 8080, 1, 65535),
    logLevel: oneOf(env, "LOG_LEVEL", "INFO", LOG_LEVELS),
    environment: env.ENVIRONMENT ?? "local",
    // Set by the image build, so the running version always matches the image tag.
    appVersion: env.APP_VERSION ?? "0.0.0-dev",
    // Seconds to let running requests finish after SIGTERM. Keep it below the grace
    // period of the platform, which sends SIGKILL when that period ends.
    shutdownTimeout: integer(env, "SHUTDOWN_TIMEOUT", 20, 1, 3600),
    // Adds /debug/error, which always fails. For testing dashboards and alerts only.
    debugRoutes: oneOf(env, "DEBUG_ROUTES", "false", ["true", "false"]) === "true",
  };
}

function integer(env, name, fallback, min, max) {
  const raw = env[name] ?? String(fallback);
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || value < min || value > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}, got "${raw}"`);
  }
  return value;
}

function oneOf(env, name, fallback, allowed) {
  const value = env[name] ?? fallback;
  if (!allowed.includes(value)) {
    throw new Error(`${name} must be one of ${allowed.join(", ")}, got "${value}"`);
  }
  return value;
}
