import { readFileSync } from "node:fs";
import { resolve } from "node:path";

try {
  process.loadEnvFile(".env");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
  if (!databaseUrl.startsWith("postgresql://") && !databaseUrl.startsWith("postgres://")) {
    console.error("DATABASE_URL must be a PostgreSQL URL to seed pgvector knowledge base.");
    process.exit(1);
  }

  const fileArg = process.argv[2];
  if (!fileArg) {
    console.log("Usage: node scripts/seed-rag-pgvector.mjs <path-to-knowledge-json>");
    console.log("Or use POST /api/admin/knowledge with ADMIN_API_TOKEN to import documents.");
    process.exit(0);
  }

  const raw = readFileSync(resolve(process.cwd(), fileArg), "utf8");
  const docs = JSON.parse(raw);
  const adminToken = process.env.ADMIN_API_TOKEN?.trim() ?? "";
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://127.0.0.1:3000";

  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/admin/knowledge`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
    },
    body: JSON.stringify({ documents: Array.isArray(docs) ? docs : [docs] }),
  });

  if (!res.ok) {
    console.error("Seed failed:", res.status, await res.text());
    process.exit(1);
  }
  console.log("Seed completed:", await res.json());
}

void main();
