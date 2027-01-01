/**
 * Runs the real script with fake commands and /proc files.
 *
 * Results must not depend on how busy the machine is.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const SCRIPT = resolve("scripts/system_health.sh");

const PROCESSES = [9, 8, 7, 6, 5, 4, 3, 2]
  .map((pid) => `${pid} root ${pid * 1024} proc ${pid}`)
  .join("\n");

function setUp(t) {
  const dir = mkdtempSync(join(tmpdir(), "system-health-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const proc = join(dir, "proc");
  const bin = join(dir, "bin");
  mkdirSync(proc);
  mkdirSync(bin);

  const fake = (name, body) =>
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });

  function run(args = [], { cpu = 10, mem = 20, disk = 50, mount = "/" } = {}) {
    writeFileSync(join(proc, "stat"), "cpu  0 0 0 0 0 0 0 0 0 0\n");
    writeFileSync(join(proc, "stat.later"), `cpu  ${cpu} 0 0 ${100 - cpu} 0 0 0 0 0 0\n`);
    writeFileSync(join(proc, "meminfo"), `MemTotal: 100000 kB\nMemAvailable: ${100 - mem}000 kB\n`);
    writeFileSync(join(proc, "loadavg"), "0.50 0.25 0.10 1/100 1234\n");
    fake("df", `cat <<'EOF'\nUse% Mounted on\n ${disk}% ${mount}\nEOF`);
    fake("ps", `cat <<'EOF'\n${PROCESSES}\nEOF`);
    // Instead of waiting, moves straight to the second CPU sample.
    fake("sleep", `cp '${proc}/stat.later' '${proc}/stat'`);
    return spawnSync(SCRIPT, args, {
      cwd: dir,
      env: { PATH: `${bin}:${process.env.PATH}`, HEALTH_PROC_DIR: proc },
      encoding: "utf8",
      timeout: 20_000,
    });
  }

  const log = (suffix = "") => join(dir, `health_log.txt${suffix}`);
  return { run, log };
}

for (const [usage, code, message] of [
  [{ disk: 80 }, 0, ""],
  [{ disk: 81 }, 1, "[WARNING] Disk usage of / is at 81% (limit 80%)\n"],
  [{ disk: 95 }, 1, "[WARNING] Disk usage of / is at 95% (limit 80%)\n"],
  [{ disk: 96 }, 2, "[CRITICAL] Disk usage of / is at 96% (limit 95%)\n"],
  [{ cpu: 90, mem: 85 }, 0, ""],
  [{ cpu: 91 }, 1, "[WARNING] CPU usage is at 91% (limit 90%)\n"],
  [{ cpu: 96 }, 2, "[CRITICAL] CPU usage is at 96% (limit 95%)\n"],
  [{ mem: 86 }, 1, "[WARNING] Memory usage is at 86% (limit 85%)\n"],
]) {
  test(`${JSON.stringify(usage)} exits with ${code}`, (t) => {
    const result = setUp(t).run([], usage);

    assert.equal(result.status, code);
    assert.equal(result.stderr, message);
  });
}

test("thresholds are configurable", (t) => {
  const { run } = setUp(t);

  assert.equal(run(["--disk", "40"], { disk: 50 }).status, 1);
  assert.equal(run(["--critical", "45"], { disk: 50 }).status, 2);
});

test("JSON output is valid and logged", (t) => {
  const { run, log } = setUp(t);

  const result = run(["--json"], { disk: 90, mount: '/mnt/my "data"' });

  const entry = JSON.parse(result.stdout);
  assert.equal(entry.status, "warning");
  assert.deepEqual(entry.disks, [{ mount: '/mnt/my "data"', percent: 90 }]);
  assert.deepEqual(
    entry.top_processes.map((process) => process.name),
    ["proc 9", "proc 8", "proc 7", "proc 6", "proc 5"],
  );
  assert.equal(entry.alerts.length, 1);
  assert.equal(readFileSync(log(), "utf8"), result.stdout);
});

test("entries are appended", (t) => {
  const { run, log } = setUp(t);

  run();
  run();

  assert.equal(readFileSync(log(), "utf8").split("status=healthy").length - 1, 2);
});

test("the log is rotated and old logs are removed", (t) => {
  const { run, log } = setUp(t);

  for (const marker of ["first", "second", "third"]) {
    writeFileSync(log(), marker + "x".repeat(1024));
    run(["--max-size-kb", "1", "--keep", "2"]);
  }

  assert.match(readFileSync(log(), "utf8"), /status=healthy/);
  assert.match(readFileSync(log(".1"), "utf8"), /^third/);
  assert.match(readFileSync(log(".2"), "utf8"), /^second/);
  assert.ok(!existsSync(log(".3")));
});

for (const args of [
  ["--disk", "abc"],
  ["--disk", "101"],
  ["--cpu"],
  ["--nope"],
  ["--log-file", "/nope/log"],
]) {
  test(`${args.join(" ")} is a usage error`, (t) => {
    const result = setUp(t).run(args);

    assert.equal(result.status, 3);
    assert.notEqual(result.stderr, "");
  });
}

test("--help shows the usage", (t) => {
  const result = setUp(t).run(["--help"]);

  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: system_health.sh/);
});
