import { spawnSync } from "node:child_process";

try {
  process.loadEnvFile(".env");
} catch (error) {
  if (error.code !== "ENOENT") {
    throw error;
  }
}

if (process.env.NODE_ENV === "production") {
  const secret = process.env.CONFIRMATION_TOKEN_SECRET?.trim();
  if (!secret || secret.length < 16 || secret === "change-this-in-production") {
    console.error(
      "CONFIRMATION_TOKEN_SECRET must be set to a non-placeholder value of at least 16 characters.",
    );
    process.exit(1);
  }
}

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
