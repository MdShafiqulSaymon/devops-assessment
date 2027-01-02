/** Used by the Docker health check, because the final image has no shell or curl. */

const response = await fetch(`http://127.0.0.1:${process.env.PORT ?? 8080}/health`);
process.exit(response.ok ? 0 : 1);
