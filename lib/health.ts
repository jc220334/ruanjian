export type HealthStatus = {
  status: "ok";
  service: "weekend-trip-assistant";
  version: string;
  timestamp: string;
};

export function getHealthStatus(now: Date = new Date()): HealthStatus {
  return {
    status: "ok",
    service: "weekend-trip-assistant",
    version: process.env.npm_package_version ?? "0.1.0",
    timestamp: now.toISOString(),
  };
}
