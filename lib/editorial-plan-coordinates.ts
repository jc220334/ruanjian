import type { FinalTripPlan } from "@/types/trip";

export type ReverseAddressGeocoder = (input: {
  address: string;
  city?: string;
}) => Promise<{ longitude: number; latitude: number }>;

function isMealAnchor(segment: { location: string }): boolean {
  return /就近用餐|餐厅与费用待确认|具体餐厅待确认/.test(segment.location);
}

/**
 * v0.4 定稿记录只保存了地址，没有保存选点经纬度。对这类历史数据按地址补查并
 * 写回缓存，避免工作台把所有城市都画到默认城市青岛。用餐节点使用相邻真实景点
 * 的坐标作为地图锚点，不代表已经预订了某家餐厅。
 */
export async function hydrateFinalPlanCoordinates(
  finalPlan: FinalTripPlan,
  city: string | undefined,
  geocode: ReverseAddressGeocoder,
): Promise<{ plan: FinalTripPlan; changed: boolean }> {
  const segments = finalPlan.sharedSegments.map((segment) => ({ ...segment }));
  const missingAddresses = Array.from(
    new Set(
      segments
        .filter(
          (segment) =>
            !segment.coordinates &&
            segment.location.trim().length > 1 &&
            !isMealAnchor(segment),
        )
        .map((segment) => segment.location),
    ),
  );

  const resolved = new Map<string, [number, number]>();
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(4, missingAddresses.length) },
    async () => {
      while (cursor < missingAddresses.length) {
        const address = missingAddresses[cursor++]!;
        try {
          const point = await geocode({
            address,
            ...(city?.trim() ? { city: city.trim() } : {}),
          });
          if (
            Number.isFinite(point.longitude) &&
            Number.isFinite(point.latitude)
          ) {
            resolved.set(address, [point.longitude, point.latitude]);
          }
        } catch {
          // 单个地址查不到时保留空坐标，不阻断行程页面展示。
        }
      }
    },
  );
  await Promise.all(workers);

  let changed = false;
  for (const segment of segments) {
    if (segment.coordinates || isMealAnchor(segment)) continue;
    const point = resolved.get(segment.location);
    if (point) {
      segment.coordinates = point;
      segment.coordSystem = "bd09";
      changed = true;
    }
  }

  // 为没有单独地址的用餐节点补一个地图锚点，避免它们被画到随机占位位置。
  let previousAnchor: [number, number] | undefined;
  for (const segment of segments) {
    if (!isMealAnchor(segment) && segment.coordinates) {
      previousAnchor = segment.coordinates;
      continue;
    }
    if (isMealAnchor(segment) && !segment.coordinates && previousAnchor) {
      segment.coordinates = previousAnchor;
      segment.coordSystem = "bd09";
      changed = true;
    }
  }
  let nextAnchor: [number, number] | undefined;
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const segment = segments[index]!;
    if (!isMealAnchor(segment) && segment.coordinates) {
      nextAnchor = segment.coordinates;
      continue;
    }
    if (isMealAnchor(segment) && !segment.coordinates && nextAnchor) {
      segment.coordinates = nextAnchor;
      segment.coordSystem = "bd09";
      changed = true;
    }
  }

  return {
    plan: changed ? { ...finalPlan, sharedSegments: segments } : finalPlan,
    changed,
  };
}
