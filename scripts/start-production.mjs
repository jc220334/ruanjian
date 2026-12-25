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

  const errors = [];
  if (process.env.TRIP_DATA_MODE !== "db") {
    errors.push("TRIP_DATA_MODE must be db for production");
  }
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
  if (!process.env.DATABASE_URL?.trim()) {
    errors.push("DATABASE_URL is required");
  }
  if (!process.env.MAP_API_KEY?.trim()) {
    errors.push("MAP_API_KEY is required for production map features");
  }
  if (
    process.env.WEATHER_PROVIDER_MODE === "live" &&
    !(
      process.env.WEATHER_API_KEY?.trim() ||
      process.env.MAP_API_KEY?.trim()
    )
  ) {
    errors.push("WEATHER_API_KEY or MAP_API_KEY is required for live weather");
  }
  if (
    process.env.DEEPSEEK_PROVIDER_MODE === "live" &&
    !process.env.DEEPSEEK_API_KEY?.trim()
  ) {
    errors.push("DEEPSEEK_API_KEY is required when DeepSeek mode is live");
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
