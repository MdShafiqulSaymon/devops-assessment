import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";

let url;
let logs;

beforeEach((t) => {
  logs = [];
  const config = loadConfig({ APP_VERSION: "1.2.3", DEBUG_ROUTES: "true" });
  const app = createApp(config, (level, message, fields) => logs.push({ level, message, ...fields }));
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      url = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
    t.after(() => server.close());
  });
});

test("GET / returns the message and version", async () => {
  const response = await fetch(url);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    message: "Hello from DevOps Task!",
    status: "running",
    version: "1.2.3",
  });
});

test("GET /health returns healthy", async () => {
  const response = await fetch(`${url}/health`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "healthy" });
});

test("GET /metrics counts requests, errors and latency", async () => {
  await fetch(url);
  await fetch(`${url}/debug/error`);

  const response = await fetch(`${url}/metrics`);
  const body = await response.text();

  assert.match(response.headers.get("content-type"), /^text\/plain/);
  assert.ok(body.includes('http_requests_total{method="GET",path="/",status="200"} 1'));
  assert.ok(body.includes('http_request_errors_total{method="GET",path="/debug/error"} 1'));
  assert.ok(body.includes('http_request_duration_seconds_count{method="GET",path="/"} 1'));
});

test("unknown URLs share one metric label", async () => {
  await fetch(`${url}/random-1`);
  await fetch(`${url}/random-2`);

  const body = await (await fetch(`${url}/metrics`)).text();

  assert.ok(body.includes('http_requests_total{method="GET",path="unmatched",status="404"} 2'));
  assert.ok(!body.includes("random-"));
});

test("an error returns 500 without showing details", async () => {
  const response = await fetch(`${url}/debug/error`);

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Internal server error" });
});

test("a request is logged without its query string", async () => {
  await fetch(`${url}/?token=secret`);

  assert.equal(logs[0].level, "info");
  assert.equal(logs[0].path, "/");
  assert.equal(logs[0].status, 200);
  assert.ok(!JSON.stringify(logs).includes("secret"));
});
