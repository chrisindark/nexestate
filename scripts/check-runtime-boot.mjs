import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const apiDir = resolve(import.meta.dirname, "../apps/api");
const entry = resolve(apiDir, "api/index.mjs");

if (!existsSync(resolve(apiDir, "dist/app.factory.js"))) {
  console.error(
    "check-runtime-boot: run `nest build` first (dist/app.factory.js missing).",
  );
  process.exit(1);
}

// Vercel's Node runtime may reject require() of ESM-only packages. Import the
// real serverless entry with require(esm) disabled so a broken dependency tree
// fails the build instead of succeeding and then crashing on first request.
// This is a module-load check only: force a non-production environment so the
// build does not depend on runtime secrets (startup validates those instead).
const result = spawnSync(
  process.execPath,
  [
    "--no-experimental-require-module",
    "--input-type=module",
    "-e",
    `await import(${JSON.stringify(entry)}); console.log('runtime entry loaded');`,
  ],
  {
    cwd: apiDir,
    encoding: "utf8",
    env: {
      ...process.env,
      NODE_ENV: "development",
      VERCEL: "",
    },
  },
);

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);

if (result.error || result.status !== 0) {
  console.error(
    "check-runtime-boot: API entry failed to load under a no-require(esm) runtime.",
  );
  process.exit(1);
}

console.log("check-runtime-boot: API entry loads without require(esm).");
