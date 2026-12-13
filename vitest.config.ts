import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    testTimeout: 15_000,
    hookTimeout: 15_000,
    include: ["**/*.test.ts"],
    exclude: ["node_modules", ".next"],
    env: {
      DATABASE_URL: process.env.DATABASE_URL ?? "file:./dev.db",
      TRIP_DATA_MODE: process.env.TRIP_DATA_MODE ?? "mock",
    },
  },
});
