import { describe, expect, it } from "vitest";

import { toMemberAgeBand } from "@/lib/member-age";

describe("member age privacy bands", () => {
  it("maps exact ages to the minimum bands needed for cycling eligibility", () => {
    expect(toMemberAgeBand(null)).toBe("unknown");
    expect(toMemberAgeBand(5)).toBe("unknown");
    expect(toMemberAgeBand(11)).toBe("under_12");
    expect(toMemberAgeBand(12)).toBe("age_12_15");
    expect(toMemberAgeBand(15)).toBe("age_12_15");
    expect(toMemberAgeBand(16)).toBe("age_16_plus");
    expect(toMemberAgeBand(68)).toBe("age_16_plus");
  });
});
