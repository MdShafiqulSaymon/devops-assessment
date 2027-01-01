/** Runs a real server process, because signals cannot be tested inside the test process. */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import { createInterface } from "node:readline";
import { test } from "node:test";

async function startSlowServer(t, env = {}) {
  const server = spawn(process.execPath, ["tests/slow-server.js"], {
    env: { ENVIRONMENT: "test", ...env },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => server.kill("SIGKILL"));
  const exited = once(server, "exit");

  const entries = [];
  const output = createInterface({ input: server.stdout });
  const logged = (message) =>
    new Promise((resolve) => {
      output.on("line", (line) => {
        const entry = JSON.parse(line);
        if (entry.message === message) resolve(entry);
      });
    });
  output.on("line", (line) => entries.push(JSON.parse(line)));

  const { port } = await logged("listening");
  return { server, port, entries, exited, logged };
}

// A reused connection, like the ones of a proxy, must not delay the shutdown.
function getKeepAlive(t, port, path) {
  const agent = new http.Agent({ keepAlive: true });
  t.after(() => agent.destroy());
  return new Promise((resolve, reject) => {
    http
      .get({ port, path, agent, host: "127.0.0.1" }, async (response) => {
        resolve({ status: response.statusCode, body: (await response.toArray()).join("") });
      })
      .on("error", reject);
  });
}

test("SIGTERM finishes the running request, then exits", { timeout: 10_000 }, async (t) => {
  const { server, port, entries, exited, logged } = await startSlowServer(t);
  const started = logged("slow started");
  const request = getKeepAlive(t, port, "/slow?ms=500");
  await started;

  server.kill("SIGTERM");

  assert.deepEqual(await request, { status: 200, body: '{"done":true}' });
  assert.deepEqual(await exited, [0, null]);
  assert.equal(entries[0].environment, "test");
  assert.ok(entries.some((entry) => entry.path === "/slow" && entry.status === 200));
  assert.equal(entries.at(-1).message, "stopped");
});

test("a request that takes too long is cut off", { timeout: 10_000 }, async (t) => {
  const { server, port, exited, logged } = await startSlowServer(t, { SHUTDOWN_TIMEOUT: "1" });
  const started = logged("slow started");
  const request = assert.rejects(getKeepAlive(t, port, "/slow?ms=8000"));
  await started;
  const before = performance.now();

  server.kill("SIGTERM");

  await request;
  assert.deepEqual(await exited, [1, null]);
  assert.ok(performance.now() - before < 5000);
});
