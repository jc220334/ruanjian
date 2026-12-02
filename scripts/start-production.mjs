import { spawnSync } from "node:child_process";

function run(command, args) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    env: process.env,
  });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run(process.execPath, ["scripts/ensure-sqlite.mjs"]);
run(process.execPath, [
  "node_modules/prisma/build/index.js",
  "generate",
]);
run(process.execPath, [
  "node_modules/prisma/build/index.js",
  "db",
  "push",
  "--skip-generate",
]);
run(process.execPath, ["node_modules/next/dist/bin/next", "start"]);
