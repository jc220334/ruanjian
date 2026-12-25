import { describe, expect, it } from "vitest";

import { resolveCityMapContext } from "@/lib/city-map-context";
import { inferCityProfile } from "@/lib/editorial-trips";

describe("city map water context", () => {
  it("does not borrow Qingdao waters for an inland city", () => {
    expect(
      resolveCityMapContext("成都", [120.33, 36.068]),
    ).toBeNull();
    expect(resolveCityMapContext("青岛", [120.33, 36.068])?.waters.length)
      .toBeGreaterThan(0);
  });

  it("marks only actual coastal destinations as coastal", () => {
    expect(inferCityProfile("成都").isCoastal).toBe(false);
    expect(inferCityProfile("杭州西湖").isCoastal).toBe(false);
    expect(inferCityProfile("青岛").isCoastal).toBe(true);
    expect(inferCityProfile("秦皇岛").isCoastal).toBe(true);
  });
});
