import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { RouteMapPreview } from "@/components/route-map-preview";

describe("route map preview", () => {
  it("renders a visual route snapshot with numbered stops and mode colors", () => {
    const html = renderToStaticMarkup(
      <RouteMapPreview
        legs={[
          {
            id: "leg-1",
            mode: "driving",
            fromName: "山海关古城景区",
            toName: "秦皇求仙入海处",
            from: { latitude: 39.998, longitude: 119.753 },
            to: { latitude: 39.944, longitude: 119.615 },
            polyline: [
              { latitude: 39.998, longitude: 119.753 },
              { latitude: 39.97, longitude: 119.68 },
              { latitude: 39.944, longitude: 119.615 },
            ],
          },
          {
            id: "leg-2",
            mode: "riding",
            fromName: "秦皇求仙入海处",
            toName: "秦皇宫",
            from: { latitude: 39.944, longitude: 119.615 },
            to: { latitude: 39.93, longitude: 119.61 },
          },
        ]}
      />,
    );

    expect(html).toContain('role="img"');
    expect(html).toContain("路线截图");
    expect(html).toContain("#0f766e");
    expect(html).toContain("#e07a5f");
    expect(html.match(/<circle/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
