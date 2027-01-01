/** Starts the HTTP server and stops it without dropping requests. */

export function startServer(app, config, logger) {
  logger.info("starting", {
    environment: config.environment,
    version: config.appVersion,
    port: config.port,
  });

  const server = app.listen(config.port, (error) => {
    if (error) throw error; // for example, the port is already in use
    logger.info("listening", { port: server.address().port });
  });
  // Node closes idle connections after 5 seconds. A proxy that reuses one at that
  // moment gets an error, so keep them longer than the usual 60 seconds of a proxy.
  server.keepAliveTimeout = 75_000;

  const stop = (signal) => shutDown(server, signal, config.shutdownTimeout, logger);
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  return server;
}

/** Accept nothing new, let running requests finish, then the process ends by itself. */
function shutDown(server, signal, timeoutSeconds, logger) {
  logger.info("stopping", { signal });

  // close() leaves a connection open if it was busy at that moment. Without this,
  // it would stay open after its last response and keep the process running.
  const closeIdle = setInterval(() => server.closeIdleConnections(), 100);
  const giveUp = setTimeout(() => {
    logger.warning("shutdown timeout reached, running requests are cut off");
    process.exit(1);
  }, timeoutSeconds * 1000);

  server.close(() => {
    clearInterval(closeIdle);
    clearTimeout(giveUp);
    logger.info("stopped");
  });
}
