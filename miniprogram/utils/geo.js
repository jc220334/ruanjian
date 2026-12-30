const EARTH_RADIUS_KM = 6371;
const X_PI = (Math.PI * 3000.0) / 180.0;

/** GCJ-02 -> BD-09 */
function gcj02ToBd09(lng, lat) {
  const z = Math.hypot(lng, lat) + 0.00002 * Math.sin(lat * X_PI);
  const theta = Math.atan2(lat, lng) + 0.000003 * Math.cos(lng * X_PI);
  return [
    Number((z * Math.cos(theta) + 0.0065).toFixed(6)),
    Number((z * Math.sin(theta) + 0.006).toFixed(6)),
  ];
}

/** BD-09 -> GCJ-02 */
function bd09ToGcj02(lng, lat) {
  const x = lng - 0.0065;
  const y = lat - 0.006;
  const z = Math.hypot(x, y) - 0.00002 * Math.sin(y * X_PI);
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * X_PI);
  return [
    Number((z * Math.cos(theta)).toFixed(6)),
    Number((z * Math.sin(theta)).toFixed(6)),
  ];
}

function toBd09Coords(coords, coordSystem) {
  if (coordSystem === "bd09") return [coords[0], coords[1]];
  return gcj02ToBd09(coords[0], coords[1]);
}

function toGcj02Coords(coords, coordSystem) {
  if (coordSystem === "bd09") return bd09ToGcj02(coords[0], coords[1]);
  return [coords[0], coords[1]];
}

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

function haversineKm(a, b) {
  const dLat = toRadians(b[1] - a[1]);
  const dLng = toRadians(b[0] - a[0]);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRadians(a[1])) * Math.cos(toRadians(b[1])) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function estimateTransitBetween(a, b) {
  const distanceKm = Number(haversineKm(a, b).toFixed(2));
  if (distanceKm <= 1.2) {
    return {
      mode: "walk",
      durationMin: Math.max(4, Math.round((distanceKm / 4.2) * 60)),
      distanceKm,
    };
  }
  if (distanceKm <= 4.5) {
    return {
      mode: "metro",
      durationMin: Math.max(10, Math.round(distanceKm * 4.5 + 6)),
      distanceKm,
    };
  }
  return {
    mode: "drive",
    durationMin: Math.max(12, Math.round(distanceKm * 2.4 + 5)),
    distanceKm,
  };
}

function recalculateDayTransits(items) {
  return (items || []).map((item, idx) => {
    const next = items[idx + 1];
    if (!next) {
      const copy = Object.assign({}, item);
      delete copy.transitToNext;
      return copy;
    }
    const est = estimateTransitBetween(item.coordinates, next.coordinates);
    return Object.assign({}, item, {
      transitToNext: {
        mode: est.mode,
        durationMin: est.durationMin,
        distanceKm: est.distanceKm,
        routeSource: "estimated",
      },
    });
  });
}

function totalRouteDistanceKm(items) {
  let total = 0;
  for (let i = 0; i < items.length - 1; i += 1) {
    total += haversineKm(items[i].coordinates, items[i + 1].coordinates);
  }
  return Number(total.toFixed(2));
}

function optimizeDayOrder(items) {
  if (!items || items.length <= 2) {
    return recalculateDayTransits(items || []);
  }
  const remaining = items.slice(1);
  const ordered = [items[0]];
  let current = items[0];

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i += 1) {
      const dist = haversineKm(current.coordinates, remaining[i].coordinates);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    const picked = remaining.splice(bestIdx, 1)[0];
    ordered.push(picked);
    current = picked;
  }

  let improved = true;
  while (improved && ordered.length >= 4) {
    improved = false;
    for (let i = 1; i < ordered.length - 2; i += 1) {
      for (let j = i + 1; j < ordered.length - 1; j += 1) {
        const before =
          haversineKm(ordered[i - 1].coordinates, ordered[i].coordinates) +
          haversineKm(ordered[j].coordinates, ordered[j + 1].coordinates);
        const after =
          haversineKm(ordered[i - 1].coordinates, ordered[j].coordinates) +
          haversineKm(ordered[i].coordinates, ordered[j + 1].coordinates);
        if (after + 0.05 < before) {
          const reversed = ordered.slice(i, j + 1).reverse();
          Array.prototype.splice.apply(ordered, [i, j - i + 1].concat(reversed));
          improved = true;
        }
      }
    }
  }

  return recalculateDayTransits(ordered);
}

function detectDayDetour(items) {
  const list = items || [];
  const currentKm = totalRouteDistanceKm(list);
  if (list.length <= 2) {
    return {
      isDetour: false,
      currentKm,
      optimalKm: currentKm,
      savedKm: 0,
      optimizedItems: list,
    };
  }
  const optimizedItems = optimizeDayOrder(list);
  const optimalKm = totalRouteDistanceKm(optimizedItems);
  const savedKm = Number((currentKm - optimalKm).toFixed(2));
  const isDetour = savedKm >= 1.2 && currentKm > optimalKm * 1.18;
  return {
    isDetour,
    currentKm,
    optimalKm,
    savedKm,
    optimizedItems,
  };
}

/**
 * 将行程站点与百度路网折线统一转换为微信原生 <map> 使用的 GCJ-02 坐标结构
 */
function buildWechatMapData(items, dayRouteLegs, accentHex) {
  const color = accentHex || "#2563eb";
  const validItems = (items || []).filter(
    (it) =>
      it &&
      Array.isArray(it.coordinates) &&
      it.coordinates.length === 2 &&
      Number.isFinite(Number(it.coordinates[0])) &&
      Number.isFinite(Number(it.coordinates[1])),
  );

  const includePoints = [];
  const markers = validItems.map((item, index) => {
    const gcj = toGcj02Coords(
      [Number(item.coordinates[0]), Number(item.coordinates[1])],
      item.coordSystem,
    );
    const point = { longitude: gcj[0], latitude: gcj[1] };
    includePoints.push(point);
    return {
      id: index + 1,
      latitude: gcj[1],
      longitude: gcj[0],
      width: 24,
      height: 24,
      alpha: 0,
      callout: {
        content: `${index + 1}. ${item.name}`,
        color: "#0f172a",
        fontSize: 12,
        borderRadius: 12,
        bgColor: "#ffffff",
        padding: 6,
        display: "ALWAYS",
        borderWidth: 1,
        borderColor: item.isBranch ? "#e14d2a" : color,
      },
      label: {
        content: String(index + 1),
        color: "#ffffff",
        fontSize: 11,
        bgColor: item.isBranch ? "#e14d2a" : color,
        borderRadius: 12,
        padding: 5,
        anchorX: -8,
        anchorY: -12,
      },
      itemName: item.name,
      address: item.address || item.name,
    };
  });

  const polyline = [];
  const legs = Array.isArray(dayRouteLegs) ? dayRouteLegs : [];
  if (legs.length > 0) {
    legs.forEach((leg) => {
      if (!leg || !Array.isArray(leg.polyline) || leg.polyline.length < 2) {
        return;
      }
      const points = leg.polyline.map((pt) => {
        const gcj = bd09ToGcj02(Number(pt[0]), Number(pt[1]));
        const coord = { longitude: gcj[0], latitude: gcj[1] };
        includePoints.push(coord);
        return coord;
      });
      polyline.push({
        points,
        color: leg.source === "baidu" ? color : "#64748b",
        width: leg.source === "baidu" ? 5 : 4,
        dottedLine: leg.source !== "baidu" || leg.transitMode === "walk",
        arrowLine: leg.source === "baidu",
      });
    });
  } else if (markers.length >= 2) {
    polyline.push({
      points: markers.map((m) => ({
        latitude: m.latitude,
        longitude: m.longitude,
      })),
      color,
      width: 4,
      dottedLine: true,
    });
  }

  let latitude = 36.066;
  let longitude = 120.33;
  if (includePoints.length > 0) {
    const sum = includePoints.reduce(
      (acc, p) => ({ lat: acc.lat + p.latitude, lng: acc.lng + p.longitude }),
      { lat: 0, lng: 0 },
    );
    latitude = Number((sum.lat / includePoints.length).toFixed(6));
    longitude = Number((sum.lng / includePoints.length).toFixed(6));
  }

  return {
    latitude,
    longitude,
    markers,
    polyline,
    includePoints,
  };
}

module.exports = {
  gcj02ToBd09,
  bd09ToGcj02,
  toBd09Coords,
  toGcj02Coords,
  haversineKm,
  estimateTransitBetween,
  recalculateDayTransits,
  totalRouteDistanceKm,
  optimizeDayOrder,
  detectDayDetour,
  buildWechatMapData,
};
