import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as typeof globalThis & {
  __weekendTripPrisma?: PrismaClient;
  __weekendTripPrismaHookRegistered?: boolean;
};

export const prisma =
  globalForPrisma.__weekendTripPrisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === "development"
        ? ["error", "warn"]
        : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__weekendTripPrisma = prisma;
}

if (
  process.env.NODE_ENV === "production" &&
  !globalForPrisma.__weekendTripPrismaHookRegistered &&
  typeof process !== "undefined" &&
  typeof process.once === "function"
) {
  globalForPrisma.__weekendTripPrismaHookRegistered = true;
  const disconnect = () => {
    void prisma.$disconnect().catch(() => {
      // Ignore disconnect errors during shutdown
    });
  };
  process.once("SIGTERM", disconnect);
  process.once("SIGINT", disconnect);
}
