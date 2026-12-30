import { spawnSync } from "node:child_process";
import net from "node:net";

try {
  process.loadEnvFile(".env");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

function checkTcpPort(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
    socket.connect(port, host);
  });
}

function runVitest(target, extraArgs = []) {
  const result = spawnSync(
    process.execPath,
    ["node_modules/vitest/vitest.mjs", "run", target, ...extraArgs],
    { stdio: "inherit", env: process.env },
  );
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

async function main() {
  console.log("[tests] Running unit tests...");
  runVitest("tests/unit");

  const dbUrl = process.env.DATABASE_URL?.trim() ?? "";
  const isPostgres =
    dbUrl.startsWith("postgresql://") || dbUrl.startsWith("postgres://");
  const forceIntegration = process.env.FORCE_INTEGRATION_TESTS === "true";

  if (forceIntegration) {
    console.log("[tests] FORCE_INTEGRATION_TESTS=true -> running integration tests...");
    runVitest("tests/integration", ["--no-file-parallelism"]);
    return;
  }

  if (!isPostgres) {
    console.log(
      "[tests] Skipping integration tests: DATABASE_URL is not configured for PostgreSQL.",
    );
    return;
  }

  try {
    const parsed = new URL(dbUrl);
    const host = parsed.hostname;
    const port = Number(parsed.port || 5432);
    const reachable = await checkTcpPort(host, port);
    if (!reachable) {
      console.log(
        `[tests] Skipping integration tests: PostgreSQL at ${host}:${port} is not reachable.`,
      );
      return;
    }
    console.log("[tests] PostgreSQL reachable -> running integration tests...");
    runVitest("tests/integration", ["--no-file-parallelism"]);
  } catch {
    console.log("[tests] Skipping integration tests: invalid DATABASE_URL.");
  }
}

void main();
