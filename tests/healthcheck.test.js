import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";

import { isHealthy } from "../src/healthcheck.js";
import { listen } from "./helpers.js";

for (const [status, healthy] of [
  [200, true],
  [503, false],
]) {
  test(`status ${status} means healthy: ${healthy}`, async (t) => {
    const url = await listen(
      t,
      http.createServer((req, res) => res.writeHead(status).end()),
    );

    assert.equal(await isHealthy(new URL(url).port), healthy);
  });
}

test("an unreachable app is unhealthy", async () => {
  // Port 1 is reserved and nothing listens on it.
  assert.equal(await isHealthy(1), false);
});
