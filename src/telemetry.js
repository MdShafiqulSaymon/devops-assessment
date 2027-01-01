/** Records one metric sample and one log line for every request. */

// Called every few seconds by probes and Prometheus, so successes are only logged at DEBUG.
const PROBE_ROUTES = new Set(["/health", "/metrics"]);

// The client left before the answer was ready. Express would still report 200 here.
const CLIENT_CLOSED_REQUEST = 499;

export function requestTelemetry(metrics, logger) {
  return (req, res, next) => {
    const start = performance.now();
    const { method, path } = req;

    // "close" comes after every request, also when the client disconnects early.
    res.once("close", () => {
      const durationMs = performance.now() - start;
      const status = res.writableFinished ? res.statusCode : CLIENT_CLOSED_REQUEST;
      // Use the route template, never the raw URL. Raw URLs are chosen by the
      // client, so each one could create a new time series.
      const route = req.route?.path ?? "unmatched";

      metrics.observe(method, route, status, durationMs / 1000);
      // The query string is left out because it can carry tokens or personal data.
      logger[levelFor(status, route)]("request completed", {
        method,
        path,
        route,
        status,
        duration_ms: Math.round(durationMs * 100) / 100,
      });
    });
    next();
  };
}

function levelFor(status, route) {
  if (status >= 500) return "error";
  if (status >= 400) return "warning";
  return PROBE_ROUTES.has(route) ? "debug" : "info";
}
