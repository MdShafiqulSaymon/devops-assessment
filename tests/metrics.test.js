import assert from "node:assert/strict";
import { test } from "node:test";

import { addFailingRoute, startApp } from "./helpers.js";

test("/metrics uses the Prometheus format", async (t) => {
  const app = await startApp(t);

  const response = await app.get("/metrics");

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/plain/);
  assert.match(await response.text(), /# TYPE http_requests_total counter/);
});

test("requests and latency are recorded", async (t) => {
  const app = await startApp(t);
  await app.get("/");
  await app.get("/");

  const body = await app.metrics();

  assert.ok(body.includes('http_requests_total{method="GET",path="/",status="200"} 2'));
  assert.ok(body.includes('http_request_duration_seconds_count{method="GET",path="/"} 2'));
  assert.ok(
    body.includes('http_request_duration_seconds_bucket{le="0.1",method="GET",path="/"} 2'),
  );
});

test("an unhandled exception counts as an error", async (t) => {
  const app = await startApp(t, { addRoutes: addFailingRoute });
  await app.get("/boom");

  const body = await app.metrics();

  assert.ok(body.includes('http_requests_total{method="GET",path="/boom",status="500"} 1'));
  assert.ok(body.includes('http_request_errors_total{method="GET",path="/boom"} 1'));
});

test("client input cannot create new series", async (t) => {
  const app = await startApp(t);
  await app.get("/random-1");
  await app.get("/random-2");

  const body = await app.metrics();

  assert.ok(body.includes('http_requests_total{method="GET",path="unmatched",status="404"} 2'));
  assert.ok(!body.includes("random-"));
});
