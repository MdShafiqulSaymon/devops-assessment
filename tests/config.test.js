import assert from "node:assert/strict";
import { test } from "node:test";

import { loadConfig } from "../src/config.js";

test("settings are read from the environment", () => {
  const config = loadConfig({ PORT: "9000", LOG_LEVEL: "DEBUG", ENVIRONMENT: "staging" });

  assert.equal(config.port, 9000);
  assert.equal(config.logLevel, "debug");
  assert.equal(config.environment, "staging");
});

test("wrong values are rejected", () => {
  assert.throws(() => loadConfig({ PORT: "70000" }), /PORT/);
  assert.throws(() => loadConfig({ LOG_LEVEL: "loud" }), /LOG_LEVEL/);
});
