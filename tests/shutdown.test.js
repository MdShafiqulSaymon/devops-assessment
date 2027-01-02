import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";

test("SIGTERM stops the app cleanly", { timeout: 10_000 }, async (t) => {
  const app = spawn(process.execPath, ["src/index.js"], { env: { PORT: "18080" } });
  t.after(() => app.kill("SIGKILL"));
  const [firstLine] = await once(app.stdout, "data");
  assert.equal(JSON.parse(firstLine).message, "started");

  app.kill("SIGTERM");

  assert.deepEqual(await once(app, "exit"), [0, null]);
});
