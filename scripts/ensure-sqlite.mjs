import { closeSync, mkdirSync, openSync } from "node:fs";
import path from "node:path";

try {
  process.loadEnvFile(".env");
} catch (error) {
  if (error.code !== "ENOENT") {
    throw error;
  }
}

const databaseUrl = process.env.DATABASE_URL ?? "file:./dev.db";

if (!databaseUrl.startsWith("file:")) {
  process.exit(0);
}

const rawPath = databaseUrl.slice("file:".length);
const normalizedPath = rawPath.replace(/^\/\//, "");
const databasePath = path.isAbsolute(normalizedPath)
  ? normalizedPath
  : path.resolve(process.cwd(), "prisma", normalizedPath);

mkdirSync(path.dirname(databasePath), { recursive: true });

try {
  closeSync(openSync(databasePath, "a"));
} catch (error) {
  console.error(`Unable to initialize SQLite database at ${databasePath}`);
  throw error;
}

console.log(`SQLite database ready: ${databasePath}`);
