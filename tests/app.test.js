import assert from "node:assert/strict";
import { test } from "node:test";

import { addFailingRoute, startApp } from "./helpers.js";

test("GET / returns the expected payload", async (t) => {
  const app = await startApp(t);

  const response = await app.get("/");

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    message: "Hello from DevOps Task!",
    status: "running",
    version: "1.2.3",
  });
});

test("GET /health returns healthy", async (t) => {
  const app = await startApp(t);

  const response = await app.get("/health");

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "healthy" });
});

test("unknown paths return 404 as JSON", async (t) => {
  const app = await startApp(t);

  const response = await app.get("/missing");

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "Not found" });
});

test("an error does not show its details to the client", async (t) => {
  const app = await startApp(t, { addRoutes: addFailingRoute });

  const response = await app.get("/boom");

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Internal server error" });
});

test("the debug route is disabled by default", async (t) => {
  const app = await startApp(t);

  assert.equal((await app.get("/debug/error")).status, 404);
});

test("the debug route fails when enabled", async (t) => {
  const app = await startApp(t, { env: { DEBUG_ROUTES: "true" } });

  assert.equal((await app.get("/debug/error")).status, 500);
});
