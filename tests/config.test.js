import assert from "node:assert/strict";
import { test } from "node:test";

import { loadConfig } from "../src/config.js";

test("settings are read from the environment", () => {
  const config = loadConfig({
    PORT: "9000",
    LOG_LEVEL: "DEBUG",
    ENVIRONMENT: "staging",
    DEBUG_ROUTES: "true",
  });

  assert.equal(config.port, 9000);
  assert.equal(config.logLevel, "DEBUG");
  assert.equal(config.environment, "staging");
  assert.equal(config.debugRoutes, true);
});

test("defaults are safe", () => {
  const config = loadConfig({});

  assert.equal(config.port, 8080);
  assert.equal(config.debugRoutes, false);
});

for (const [name, value] of [
  ["PORT", "70000"],
  ["PORT", "80abc"],
  ["PORT", ""],
  ["LOG_LEVEL", "LOUD"],
  ["SHUTDOWN_TIMEOUT", "0"],
  ["DEBUG_ROUTES", "yes"],
]) {
  test(`${name}="${value}" is rejected`, () => {
    assert.throws(() => loadConfig({ [name]: value }), new RegExp(name));
  });
}
