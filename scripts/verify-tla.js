#!/usr/bin/env node
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const specsDir = path.join(repoRoot, "specs", "tla");
const requireEverystate = process.argv.includes("--require-everystate");

function findSpecs() {
  if (!fs.existsSync(specsDir)) {
    throw new Error(`Missing TLA+ specs directory: ${specsDir}`);
  }
  return fs
    .readdirSync(specsDir)
    .filter((entry) => entry.endsWith(".tla"))
    .sort()
    .map((entry) => path.join(specsDir, entry));
}

function hasEverystate() {
  const result = spawnSync("everystate", ["--version"], { encoding: "utf8" });
  return result.status === 0;
}

function run() {
  if (!hasEverystate()) {
    if (requireEverystate) {
      console.error(
        "[verify:tla] everystate binary is required but was not found on PATH.",
      );
      process.exit(1);
    }
    console.log(
      "[verify:tla] SKIP: everystate binary not installed on this machine.",
    );
    return;
  }

  const specs = findSpecs();
  if (specs.length === 0) {
    console.error("[verify:tla] No .tla specs found.");
    process.exit(1);
  }

  for (const specPath of specs) {
    const label = path.relative(repoRoot, specPath);
    const result = spawnSync("everystate", ["-workers", "auto", specPath], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    if (result.status !== 0) {
      console.error(`[verify:tla] FAIL ${label} (exit ${result.status})`);
      if (result.stdout) console.error(result.stdout);
      if (result.stderr) console.error(result.stderr);
      process.exit(result.status ?? 1);
    }
    const summaryLine = (result.stdout || "")
      .split("\n")
      .find((line) => line.includes("distinct states found"));
    console.log(`[verify:tla] PASS ${label} — ${summaryLine?.trim() ?? "OK"}`);
  }
}

if (require.main === module) {
  run();
}

module.exports = { findSpecs, hasEverystate };
