import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

try {
  process.loadEnvFile(".env");
} catch (error) {
  if (error.code !== "ENOENT") {
    throw error;
  }
}

const role = (process.env.PROCESS_ROLE ?? "app").trim().toLowerCase();

if (process.env.NODE_ENV === "production") {
  const errors = [];
  const secret = process.env.CONFIRMATION_TOKEN_SECRET?.trim();
  if (!secret || secret.length < 16 || secret === "change-this-in-production") {
    errors.push(
      "CONFIRMATION_TOKEN_SECRET must be set to a non-placeholder value of at least 16 characters.",
    );
  }

  if (process.env.TRIP_DATA_MODE !== "db") {
    errors.push("TRIP_DATA_MODE must be db for production");
  }
  const dbUrl = process.env.DATABASE_URL?.trim() ?? "";
  if (
    !dbUrl.startsWith("postgresql://") &&
    !dbUrl.startsWith("postgres://")
  ) {
    errors.push("DATABASE_URL must be a PostgreSQL connection string for production");
  }
  if (!process.env.REDIS_URL?.trim()) {
    errors.push("REDIS_URL is required for production (rate limiting, pub/sub, queue)");
  }
  if (role === "app") {
    if (process.env.SESSION_COOKIE_SECURE !== "true") {
      errors.push("SESSION_COOKIE_SECURE must be true for HTTPS");
    }
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    if (
      process.env.ALLOW_INSECURE_HTTP !== "true" &&
      !appUrl.startsWith("https://")
    ) {
      errors.push(
        "NEXT_PUBLIC_APP_URL must use HTTPS unless ALLOW_INSECURE_HTTP=true",
      );
    }
    for (const name of [
      "AI_RATE_LIMIT_PER_MINUTE",
      "AI_DAILY_QUOTA",
      "MAP_RATE_LIMIT_PER_MINUTE",
      "MAP_DAILY_QUOTA",
    ]) {
      const value = Number(process.env[name]);
      if (!Number.isInteger(value) || value <= 0) {
        errors.push(`${name} must be a positive integer`);
      }
    }
  }
  if (errors.length > 0) {
    console.error("Production configuration validation failed:");
    for (const error of errors) console.error(`- ${error}`);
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

if (role === "app" && process.env.RUN_MIGRATIONS_ON_START === "true") {
  run(process.execPath, [
    "node_modules/prisma/build/index.js",
    "migrate",
    "deploy",
  ]);
}

if (role === "worker") {
  run(process.execPath, ["node_modules/tsx/dist/cli.mjs", "server/worker.ts"]);
} else if (role === "collab") {
  run(process.execPath, ["node_modules/tsx/dist/cli.mjs", "server/collab-server.ts"]);
} else if (existsSync(".next/standalone/server.js")) {
  run(process.execPath, [".next/standalone/server.js"]);
} else {
  run(process.execPath, ["node_modules/next/dist/bin/next", "start"]);
}
