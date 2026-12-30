import { describe, expect, it } from "vitest";

import { REDACT_PATHS } from "@/lib/infra/logger";
import {
  buildObjectKey,
  MAX_UPLOAD_BYTES,
  validateUploadRequest,
} from "@/lib/infra/storage";
import {
  recordAiMetric,
  renderPrometheusMetrics,
  resetMetricsForTests,
} from "@/lib/infra/telemetry";
import {
  buildHotelDeepLinks,
  buildRideDeepLinks,
  buildTransportDeepLinks,
  searchHotelsWithOtaFallback,
} from "@/lib/providers";
import { computeRrfScore, formatVectorLiteral } from "@/lib/rag/pgvector-store";

describe("production storage, OTA adapters, pgvector RAG, and telemetry", () => {
  it("validates upload MIME types and byte limits", () => {
    expect(validateUploadRequest({ mimeType: "image/jpeg", byteSize: 1024 }).ok).toBe(true);
    expect(validateUploadRequest({ mimeType: "application/x-sh", byteSize: 100 }).ok).toBe(false);
    expect(
      validateUploadRequest({ mimeType: "image/png", byteSize: MAX_UPLOAD_BYTES + 1 }).ok,
    ).toBe(false);
    const key = buildObjectKey({
      purpose: "receipt",
      tripId: "trip-1",
      mimeType: "image/webp",
    });
    expect(key).toMatch(/^receipt\/trips\/trip-1\/\d{4}\/\d{2}\/\d{2}\/.+\.webp$/);
  });

  it("builds accurate hotel, transport, and ride deep links", () => {
    const hotelLinks = buildHotelDeepLinks({
      destination: "青岛",
      hotelName: "海景酒店",
      checkIn: "2026-12-12",
      checkOut: "2026-12-13",
    });
    expect(hotelLinks.ctrip).toContain("checkIn=2026-12-12");
    expect(hotelLinks.fliggy).toContain("fliggy.com");

    const railLinks = buildTransportDeepLinks({
      origin: "北京",
      destination: "青岛",
      departDate: "2026-12-12",
      mode: "rail",
    });
    expect(railLinks.railway12306).toContain("12306.cn");

    const rideLinks = buildRideDeepLinks({
      origin: "青岛站",
      destination: "栈桥",
      city: "青岛",
    });
    expect(rideLinks.amap).toContain("amap.com");
    expect(rideLinks.baidu).toContain("map.baidu.com");
  });

  it("falls back cleanly when commercial hotel OTA is unconfigured", async () => {
    delete process.env.OTA_HOTEL_PROVIDER;
    delete process.env.AMAP_API_KEY;
    delete process.env.MAP_API_KEY;
    const res = await searchHotelsWithOtaFallback({ destination: "青岛" });
    expect(res.source).toBe("poi_estimate_with_links");
    expect(res.disclaimer).toContain("未接入实时商业 OTA");
  });

  it("formats pgvector literals and computes RRF scores", () => {
    expect(formatVectorLiteral([0.1, 0.25, -0.5])).toBe("[0.1,0.25,-0.5]");
    expect(computeRrfScore([0, 0])).toBeGreaterThan(computeRrfScore([0, null]));
  });

  it("redacts sensitive log paths and renders Prometheus metrics", () => {
    expect(REDACT_PATHS).toContain("password");
    expect(REDACT_PATHS).toContain("apiKey");
    expect(REDACT_PATHS).toContain("headers.authorization");

    resetMetricsForTests();
    recordAiMetric({
      provider: "deepseek",
      model: "deepseek-chat",
      status: "ok",
      durationMs: 320,
      promptTokens: 100,
      completionTokens: 50,
    });
    const output = renderPrometheusMetrics();
    expect(output).toContain('app_ai_requests_total{provider="deepseek"');
    expect(output).toContain("process_resident_memory_bytes");
  });
});
