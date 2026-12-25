import { describe, expect, it } from "vitest";

import { resolveConcreteDestination } from "@/lib/destination-intent";

describe("destination intent", () => {
  it("keeps concrete places and rejects theme-only preferences", () => {
    expect(resolveConcreteDestination("成都")).toBe("成都");
    expect(resolveConcreteDestination("苏州市")).toBe("苏州市");
    expect(resolveConcreteDestination("青岛看海")).toBe("青岛");
    expect(resolveConcreteDestination("成都和重庆")).toBe("成都和重庆");

    expect(resolveConcreteDestination("海边")).toBeNull();
    expect(resolveConcreteDestination("看海、拍照")).toBeNull();
    expect(resolveConcreteDestination("距离远近")).toBeNull();
    expect(resolveConcreteDestination("")).toBeNull();
  });
});
