import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { test } from "node:test";

import { createLogger } from "../src/logger.js";
import { addFailingRoute, startApp } from "./helpers.js";

test("a request is logged as JSON without its query string", async (t) => {
  const app = await startApp(t);

  await app.get("/?token=secret");

  const [entry] = app.requests();
  assert.equal(entry.level, "info");
  assert.equal(entry.method, "GET");
  assert.equal(entry.path, "/");
  assert.equal(entry.route, "/");
  assert.equal(entry.status, 200);
  assert.ok(entry.duration_ms >= 0);
  assert.ok(!app.lines.join("").includes("secret"));
});

for (const [path, level] of [
  ["/", "info"],
  ["/health", "debug"],
  ["/missing", "warning"],
  ["/boom", "error"],
]) {
  test(`a request to ${path} is logged as ${level}`, async (t) => {
    const app = await startApp(t, { addRoutes: addFailingRoute });

    await app.get(path);

    assert.equal(app.requests()[0].level, level);
  });
}

test("a client that leaves early is logged as 499", async (t) => {
  let closed;
  const app = await startApp(t, {
    addRoutes: (server) =>
      server.get("/never", (req, res) => {
        closed = once(res, "close");
        request.destroy();
      }),
  });
  const request = http.get(`${app.url}/never`);

  await once(request, "error");
  await closed;

  assert.equal(app.requests()[0].status, 499);
});

test("an exception stays on one line", () => {
  const lines = [];
  const logger = createLogger("INFO", (line) => lines.push(line));

  logger.error("failed", { error: new TypeError("broken") });

  assert.equal(lines[0].indexOf("\n"), lines[0].length - 1);
  assert.match(JSON.parse(lines[0]).exception, /TypeError: broken/);
});

test("entries below the minimum level are dropped", () => {
  const lines = [];
  const logger = createLogger("WARNING", (line) => lines.push(line));

  logger.info("hidden");
  logger.warning("shown");

  assert.equal(lines.length, 1);
});
