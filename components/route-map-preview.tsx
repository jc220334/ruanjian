import { routeModeLabels, type RouteTravelMode } from "@/lib/route-mode-recommendation";

type Coordinate = {
  latitude: number;
  longitude: number;
};

export type RouteMapPreviewLeg = {
  id: string;
  mode: RouteTravelMode;
  fromName: string;
  toName: string;
  from: Coordinate;
  to: Coordinate;
  polyline?: Coordinate[];
};

const modeColors: Record<RouteTravelMode, string> = {
  driving: "#0f766e",
  walking: "#2a9d8f",
  riding: "#e07a5f",
  transit: "#3478c6",
};

function downsample(points: Coordinate[], maxPoints: number): Coordinate[] {
  if (points.length <= maxPoints) return points;
  const step = Math.ceil(points.length / maxPoints);
  const sampled = points.filter((_, index) => index % step === 0);
  const last = points.at(-1);
  if (last && sampled.at(-1) !== last) sampled.push(last);
  return sampled;
}

function legPoints(leg: RouteMapPreviewLeg): Coordinate[] {
  if (leg.polyline && leg.polyline.length > 1) {
    return downsample(leg.polyline, 90);
  }
  return [leg.from, leg.to];
}

export function RouteMapPreview({
  legs,
  variant = "card",
}: {
  legs: RouteMapPreviewLeg[];
  variant?: "card" | "overlay";
}) {
  const legPaths = legs.map((leg) => ({
    leg,
    points: legPoints(leg),
  }));
  const allPoints = legPaths.flatMap((item) => item.points);
  if (allPoints.length === 0) return null;

  const width = 720;
  const height = 360;
  const padding = 34;
  const minLongitude = Math.min(...allPoints.map((point) => point.longitude));
  const maxLongitude = Math.max(...allPoints.map((point) => point.longitude));
  const minLatitude = Math.min(...allPoints.map((point) => point.latitude));
  const maxLatitude = Math.max(...allPoints.map((point) => point.latitude));
  const longitudeSpan = Math.max(0.012, maxLongitude - minLongitude);
  const latitudeSpan = Math.max(0.009, maxLatitude - minLatitude);
  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;
  const scale = Math.min(
    innerWidth / longitudeSpan,
    innerHeight / latitudeSpan,
  );
  const centerLongitude = (minLongitude + maxLongitude) / 2;
  const centerLatitude = (minLatitude + maxLatitude) / 2;

  const project = (point: Coordinate) => ({
    x: width / 2 + (point.longitude - centerLongitude) * scale,
    y: height / 2 - (point.latitude - centerLatitude) * scale,
  });
  const toPath = (points: Coordinate[]) =>
    points
      .map((point, index) => {
        const projected = project(point);
        return `${index === 0 ? "M" : "L"}${projected.x.toFixed(1)},${projected.y.toFixed(1)}`;
      })
      .join(" ");
  const markers = legPaths.map((item, index) => ({
    name:
      index === 0
        ? item.leg.fromName
        : legPaths[index - 1].leg.toName,
    point: project(item.points[0]),
    number: index + 1,
  }));
  const finalLeg = legPaths.at(-1);
  if (finalLeg) {
    markers.push({
      name: finalLeg.leg.toName,
      point: project(finalLeg.points.at(-1)!),
      number: legPaths.length + 1,
    });
  }

  return (
    <div
      className={
        variant === "overlay"
          ? "route-map-overlay"
          : "route-map-frame"
      }
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`路线截图：${legs.map((leg) => `${leg.fromName}到${leg.toName}${routeModeLabels[leg.mode]}`).join("，")}`}
      >
        <defs>
          <linearGradient id="route-map-background" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f2faf7" />
            <stop offset="58%" stopColor="#fbfdfc" />
            <stop offset="100%" stopColor="#fff5ef" />
          </linearGradient>
          <pattern
            id="route-map-dots"
            width="28"
            height="28"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="3" cy="3" r="1.2" fill="#c9dfda" />
          </pattern>
          <filter id="route-map-shadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow
              dx="0"
              dy="3"
              stdDeviation="4"
              floodColor="#132a2e"
              floodOpacity="0.14"
            />
          </filter>
        </defs>

        {variant === "card" && (
          <>
            <rect
              width={width}
              height={height}
              rx="24"
              fill="url(#route-map-background)"
            />
            <rect
              width={width}
              height={height}
              rx="24"
              fill="url(#route-map-dots)"
              opacity="0.62"
            />
            <path
              d={`M0 ${height * 0.72} C ${width * 0.18} ${height * 0.55}, ${width * 0.28} ${height * 0.9}, ${width * 0.45} ${height * 0.72} S ${width * 0.78} ${height * 0.48}, ${width} ${height * 0.68}`}
              fill="none"
              stroke="#dcebe7"
              strokeWidth="28"
              opacity="0.65"
            />
            <path
              d={`M ${width * 0.08} 0 C ${width * 0.2} ${height * 0.2}, ${width * 0.08} ${height * 0.38}, ${width * 0.24} ${height * 0.55} S ${width * 0.32} ${height * 0.86}, ${width * 0.42} ${height}`}
              fill="none"
              stroke="#e7f2ef"
              strokeWidth="16"
              opacity="0.78"
            />
          </>
        )}

        <g filter="url(#route-map-shadow)">
          {legPaths.map(({ leg, points }, legIndex) => {
            const path = toPath(points);
            return (
              <g key={`${leg.id}-${legIndex}`}>
                <path
                  d={path}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth="11"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={path}
                  fill="none"
                  stroke={modeColors[leg.mode]}
                  strokeWidth="5.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={leg.mode === "walking" ? "2 10" : undefined}
                />
              </g>
            );
          })}
        </g>

        {markers.map((marker) => (
          <g key={`${marker.number}-${marker.name}`}>
            <circle
              cx={marker.point.x}
              cy={marker.point.y}
              r="15"
              fill="#0f766e"
              stroke="#ffffff"
              strokeWidth="4"
              filter="url(#route-map-shadow)"
            />
            <text
              x={marker.point.x}
              y={marker.point.y + 5}
              textAnchor="middle"
              fill="#ffffff"
              fontSize="13"
              fontWeight="800"
            >
              {marker.number}
            </text>
          </g>
        ))}

        {variant === "card" && (
          <g transform={`translate(${width - 76} 22)`}>
            <rect width="54" height="30" rx="15" fill="#ffffff" opacity="0.9" />
            <path d="M27 7 L34 22 L27 18 L20 22 Z" fill="#0f766e" />
          </g>
        )}
      </svg>
      {variant === "card" && (
        <div className="route-map-legend" aria-hidden="true">
          {Array.from(new Set(legs.map((leg) => leg.mode))).map((mode) => (
            <span key={mode}>
              <i style={{ background: modeColors[mode] }} />
              {routeModeLabels[mode]}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
