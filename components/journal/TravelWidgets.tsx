"use client";

import Image from "next/image";
import {
  useEffect,
  useId,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  IconCloudSun,
  IconCompass,
  IconEdit,
  IconGitBranch,
  IconMapPin,
  IconRefresh,
  IconShield,
  IconTrain,
  IconUsers,
} from "@/components/ui-icons";
import {
  classifyPlaceVisual,
  matchLocalPlacePhoto,
  splitScheduleTitle,
  type PlaceVisualKind,
} from "@/lib/place-photos";
import type { PlacePhotoResult } from "@/lib/services/place-photo-service";
import { dateTime, money } from "@/lib/web-client";
import type { TravelBranch, TravelSegment, TripLodging } from "@/types/trip";

export interface DonutSegment {
  label: string;
  cents: number;
  color: string;
}

export function BudgetDonutChart({
  totalCents,
  memberCount = 1,
  segments,
  title = "费用分摊概览",
}: {
  totalCents: number;
  memberCount?: number;
  segments: DonutSegment[];
  title?: string;
}) {
  const safeTotal = Math.max(
    1,
    segments.reduce((sum, s) => sum + Math.max(0, s.cents), 0),
  );
  const perPersonCents =
    memberCount > 0 ? Math.round(totalCents / memberCount) : totalCents;

  const radius = 52;
  const circumference = 2 * Math.PI * radius;

  const arcs = segments.reduce<
    Array<DonutSegment & { dash: number; offset: number }>
  >((acc, seg) => {
    const prevUsed = acc.reduce((sum, item) => sum + item.dash, 0);
    const ratio = Math.max(0, seg.cents) / safeTotal;
    const dash = ratio * circumference;
    acc.push({
      ...seg,
      dash,
      offset: -prevUsed,
    });
    return acc;
  }, []);

  return (
    <div className="donut-chart-card">
      <div className="donut-chart-head">
        <h3>{title}</h3>
        <span className="donut-head-meta tabular-nums">
          {memberCount} 人参考
        </span>
      </div>
      <div className="donut-chart-stage">
        <svg
          className="donut-svg"
          width="148"
          height="148"
          viewBox="0 0 148 148"
          role="img"
          aria-label={`${title}，总计 ${money(totalCents)}`}
        >
          <circle
            cx="74"
            cy="74"
            r={radius}
            fill="none"
            stroke="var(--bg-subtle)"
            strokeWidth="16"
          />
          <g transform="rotate(-90 74 74)">
            {arcs.map((arc) =>
              arc.dash > 0.5 ? (
                <circle
                  key={arc.label}
                  cx="74"
                  cy="74"
                  r={radius}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth="16"
                  strokeDasharray={`${arc.dash} ${circumference}`}
                  strokeDashoffset={arc.offset}
                  strokeLinecap="butt"
                />
              ) : null,
            )}
          </g>
        </svg>
        <div className="donut-center-label tabular-nums">
          <small>总计</small>
          <strong>{money(totalCents)}</strong>
          <span>人均 {money(perPersonCents)}</span>
        </div>
      </div>

      <div className="donut-legend-row tabular-nums">
        {segments.map((seg) => (
          <div className="donut-legend-item" key={seg.label}>
            <span
              className="donut-legend-dot"
              style={{ backgroundColor: seg.color }}
              aria-hidden="true"
            />
            <span>{seg.label}</span>
            <strong>{money(seg.cents)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProgressRingPill({
  percent,
  title,
  subtitle,
  tone = "accent",
}: {
  percent: number;
  title: string;
  subtitle: string;
  tone?: "accent" | "branch";
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const r = 17;
  const c = 2 * Math.PI * r;
  const dash = (clamped / 100) * c;

  return (
    <div className={`progress-ring-pill tone-${tone}`}>
      <div className="progress-ring-svg-wrap">
        <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            stroke="var(--bg-subtle)"
            strokeWidth="4"
          />
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            stroke={
              tone === "branch"
                ? "var(--branch-accent)"
                : "var(--accent-destination)"
            }
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${c}`}
            transform="rotate(-90 22 22)"
          />
        </svg>
        <span className="progress-ring-pct tabular-nums">{clamped}%</span>
      </div>
      <div className="progress-ring-copy">
        <strong>{title}</strong>
        <span>{subtitle}</span>
      </div>
    </div>
  );
}

export interface ScenicCityStamp {
  city: string;
  chipLabel?: string;
  landmark: string;
  file: string;
  code: string;
  en: string;
}

export const SCENIC_CITY_STAMPS: ScenicCityStamp[] = [
  {
    city: "青岛",
    landmark: "青岛 · 栈桥海滨实景",
    file: "/images/china/qingdao-zhanqiao.jpg",
    code: "TAO",
    en: "QINGDAO",
  },
  {
    city: "杭州",
    landmark: "杭州 · 西湖晨雾断桥",
    file: "/images/china/hangzhou-westlake-hd.jpg",
    code: "HGH",
    en: "HANGZHOU",
  },
  {
    city: "苏州",
    landmark: "苏州 · 姑苏古典园林",
    file: "/images/china/suzhou-garden.jpg",
    code: "SZV",
    en: "SUZHOU",
  },
  {
    city: "厦门",
    landmark: "厦门 · 沙坡尾暮色渔港",
    file: "/images/china/xiamen-shapowei.jpg",
    code: "XMN",
    en: "XIAMEN",
  },
  {
    city: "桂林",
    landmark: "桂林 · 遇龙河喀斯特山水",
    file: "/images/china/guilin-yulong-bamboo.jpg",
    code: "KWL",
    en: "GUILIN",
  },
  {
    city: "重庆",
    landmark: "重庆 · 洪崖洞山城江景",
    file: "/images/china/chongqing-hongyadong.jpg",
    code: "CKG",
    en: "CHONGQING",
  },
  {
    city: "西安",
    landmark: "西安 · 古城墙日落骑行",
    file: "/images/china/xian-city-wall.jpg",
    code: "XIY",
    en: "XI'AN",
  },
  {
    city: "秦皇岛",
    landmark: "秦皇岛 · 北戴河海岸实景",
    file: "/images/china/qinhuangdao-beidaihe.jpg",
    code: "BPE",
    en: "BEIDAIHE",
  },
  {
    city: "南京",
    landmark: "南京 · 明城墙与秦淮河",
    file: "/images/china/nanjing-qinhuai.jpg",
    code: "NKG",
    en: "NANJING",
  },
  {
    city: "洛阳",
    landmark: "洛阳 · 龙门石窟实景",
    file: "/images/china/luoyang-longmen.jpg",
    code: "LYA",
    en: "LUOYANG",
  },
  {
    city: "青岛",
    chipLabel: "青岛 · 八大关",
    landmark: "青岛 · 八大关秋日梧桐",
    file: "/images/china/qingdao-badaguan.jpg",
    code: "TAO",
    en: "BADAGUAN",
  },
  {
    city: "杭州",
    chipLabel: "杭州 · 龙井",
    landmark: "杭州 · 龙井晨雾茶园",
    file: "/images/china/hangzhou-longjing-tea.jpg",
    code: "HGH",
    en: "LONGJING",
  },
];

const ORIGIN_CITY_CODES: Array<[string, string]> = [
  ["北京", "BJS"],
  ["上海", "SHA"],
  ["广州", "CAN"],
  ["深圳", "SZX"],
  ["杭州", "HGH"],
  ["南京", "NKG"],
  ["西安", "XIY"],
  ["成都", "CTU"],
  ["重庆", "CKG"],
  ["青岛", "TAO"],
];

export function resolveScenicCityStamp(destinationName: string): ScenicCityStamp {
  const clean = destinationName.trim();
  if (clean) {
    const matched = SCENIC_CITY_STAMPS.find(
      (item) => clean.includes(item.city) || item.city.includes(clean),
    );
    if (matched) return matched;
  }
  return SCENIC_CITY_STAMPS[0];
}

export function resolveOriginCode(originName: string): string {
  const clean = originName.trim();
  if (!clean) return "DEP";
  const matched = ORIGIN_CITY_CODES.find(([city]) => clean.includes(city));
  return matched ? matched[1] : "DEP";
}

function ScenicMotionLayer() {
  return (
    <div className="scenic-motion-layer" aria-hidden="true">
      <div className="scenic-cloud scenic-cloud-1" />
      <div className="scenic-cloud scenic-cloud-2" />
      <svg
        className="scenic-breeze-svg"
        viewBox="0 0 360 420"
        preserveAspectRatio="none"
      >
        <path
          className="scenic-breeze-path"
          d="M -24 128 C 72 96, 178 158, 384 114"
        />
        <path
          className="scenic-breeze-path scenic-breeze-path-2"
          d="M -18 286 C 98 258, 224 312, 382 272"
        />
      </svg>
      <span className="scenic-glint scenic-glint-1" />
      <span className="scenic-glint scenic-glint-2" />
      <span className="scenic-glint scenic-glint-3" />
    </div>
  );
}

export function RealScenicArchStage({
  destinationName,
  originName,
  memberCount = 5,
  priority = false,
}: {
  destinationName: string;
  originName?: string;
  memberCount?: number;
  priority?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const stamp = resolveScenicCityStamp(destinationName);
  const originLabel = originName?.trim() || "北京";
  const ringPathId = `scenic-orbit-ring-${uid}`;

  return (
    <div className="scenic-arch-stage">
      <div className="scenic-arch-frame">
        <Image
          key={stamp.file}
          src={stamp.file}
          alt={stamp.landmark}
          fill
          sizes="(max-width: 1024px) 100vw, 440px"
          className="object-cover scenic-ken-burns"
          priority={priority}
        />
        <ScenicMotionLayer />

        <div className="scenic-arch-caption">
          <span className="scenic-caption-route tabular-nums">
            {originLabel} ⇢ {stamp.city} · {memberCount} 人周末
          </span>
          <strong>{stamp.landmark}</strong>
        </div>
      </div>

      <span className="scenic-live-pill">
        <span className="scenic-live-dot" aria-hidden="true" />
        实景动效
      </span>

      <div
        key={stamp.city}
        className="scenic-orbit-stamp"
        aria-hidden="true"
      >
        <svg className="scenic-orbit-svg" viewBox="0 0 120 120">
          <defs>
            <path
              id={ringPathId}
              d="M 60,60 m -43,0 a 43,43 0 1,1 86,0 a 43,43 0 1,1 -86,0"
            />
          </defs>
          <text className="scenic-orbit-text">
            <textPath href={`#${ringPathId}`} startOffset="0%">
              {`${stamp.en} · 2026 · CO-CREATE · `}
            </textPath>
          </text>
        </svg>
        <div className="scenic-orbit-core">
          <IconCompass size={14} />
          <strong>{stamp.city}</strong>
          <span>{stamp.code}</span>
        </div>
      </div>
    </div>
  );
}

export function PostcardHeroBanner({
  statusBadge,
  title,
  subtitle,
  destinationName,
  stampTitle,
  stampSubtitle,
  members,
  currentMemberId,
  weatherText,
  onWeatherClick,
  weatherActive = false,
  actions,
}: {
  statusBadge: string;
  title: string;
  subtitle: string;
  destinationName: string;
  stampTitle: string;
  stampSubtitle: string;
  members: Array<{ id: string; name: string }>;
  currentMemberId?: string;
  weatherText?: string;
  onWeatherClick?: () => void;
  weatherActive?: boolean;
  actions?: ReactNode;
}) {
  const scenicStamp = resolveScenicCityStamp(destinationName);

  return (
    <section className="postcard-hero-banner" aria-label={title}>
      <div className="postcard-arch-stage">
        <div className="postcard-arch-frame">
          <Image
            key={scenicStamp.file}
            src={scenicStamp.file}
            alt={scenicStamp.landmark}
            fill
            sizes="(max-width: 768px) 100vw, 320px"
            className="object-cover scenic-ken-burns"
          />
          <ScenicMotionLayer />
        </div>
        <div className="postcard-stamp stamp-orbit-slow" aria-hidden="true">
          <small>{stampTitle}</small>
          <strong>{destinationName}</strong>
          <span>{stampSubtitle}</span>
        </div>
      </div>

      <div className="postcard-hero-body">
        <span className="postcard-status-pill">
          <span className="postcard-status-dot" aria-hidden="true" />
          {statusBadge}
        </span>

        <h2>{title}</h2>
        <p className="postcard-lead">{subtitle}</p>

        <div className="postcard-meta-bar">
          <div className="postcard-avatar-group">
            <div className="postcard-avatar-stack">
              {members.slice(0, 6).map((m) => (
                <span
                  key={m.id}
                  title={m.name}
                  className={
                    m.id === currentMemberId
                      ? "postcard-avatar is-me"
                      : "postcard-avatar"
                  }
                >
                  {m.name.slice(-1)}
                </span>
              ))}
            </div>
            <span className="postcard-member-names">
              {members
                .slice(0, 3)
                .map((m) => m.name)
                .join("、")}
              {members.length > 3 ? ` 等 ${members.length} 人` : ` · ${members.length} 人同行`}
            </span>
          </div>

          {weatherText && onWeatherClick && (
            <button
              type="button"
              className={`postcard-weather-pill postcard-date-trigger ${weatherActive ? "is-active" : ""}`}
              onClick={onWeatherClick}
              aria-label="修改旅行日期"
              aria-expanded={weatherActive}
              title="修改旅行日期"
            >
              <IconCloudSun size={15} />
              <span>{weatherText}</span>
              <IconEdit size={13} />
            </button>
          )}
          {weatherText && !onWeatherClick && (
            <span className="postcard-weather-pill">
              <IconCloudSun size={15} />
              <span>{weatherText}</span>
            </span>
          )}
        </div>

        {actions && <div className="postcard-actions">{actions}</div>}
      </div>
    </section>
  );
}

type TimelineEntry =
  | (TravelSegment & { branch: false; detail: string })
  | (TravelBranch & { branch: true });

function isTicketEntry(entry: TimelineEntry): boolean {
  if (entry.branch && entry.kind.includes("transport")) return true;
  if (entry.title.includes("→") || /高铁|航班|返程|火车|列车|G\d+|D\d+/.test(entry.title)) {
    return true;
  }
  return /G\d+|D\d+|站|机场/.test(entry.detail);
}

function extractTrainCode(text: string): string | null {
  const match = text.match(/[GDKCZT]\d{1,5}/);
  return match ? match[0] : null;
}

function groupDayKey(iso: string): string {
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      month: "numeric",
      day: "numeric",
      weekday: "short",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

const clientPhotoCache = new Map<string, PlacePhotoResult | null>();

function PlaceSealIcon({ kind }: { kind: PlaceVisualKind }) {
  switch (kind) {
    case "coastal":
      return (
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
          <path d="M2 17c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
          <circle cx="12" cy="6.5" r="2.2" />
        </svg>
      );
    case "heritage":
      return (
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 10h16" />
          <path d="M6 10l6-5 6 5" />
          <path d="M7 10v8M12 10v8M17 10v8" />
          <path d="M4 18h16" />
        </svg>
      );
    case "museum":
      return (
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 10l9-5 9 5H3z" />
          <path d="M6 10v7M10 10v7M14 10v7M18 10v7" />
          <path d="M4 17h16M3 20h18" />
        </svg>
      );
    case "park":
      return (
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20v-6" />
          <path d="M12 4l5 6h-3l4 5H6l4-5H7l5-6z" />
        </svg>
      );
    case "dining":
      return (
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 12h16a7 7 0 0 1-14 0z" />
          <path d="M9 8V5M13 8V4M17 8V6" />
        </svg>
      );
    case "lodging":
      return (
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 17v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5" />
          <path d="M3 14h18M7 10V7h4v3" />
        </svg>
      );
    case "transit":
      return <IconTrain size={22} />;
    case "district":
    default:
      return <IconMapPin size={22} />;
  }
}

function JournalSpotAvatar({
  displayName,
  detail,
  destinationName,
  localPhotoUrl,
  localPhotoTitle,
  spotNumber,
}: {
  displayName: string;
  detail: string;
  destinationName: string;
  localPhotoUrl: string | null;
  localPhotoTitle: string | null;
  spotNumber: number;
}) {
  const visual = classifyPlaceVisual(displayName, detail);
  const cacheKey = `${destinationName.trim()}::${displayName.trim()}`;
  const [remotePhoto, setRemotePhoto] = useState<PlacePhotoResult | null>(() => {
    if (localPhotoUrl) return null;
    const hit = clientPhotoCache.get(cacheKey);
    return hit && hit.source !== "local_curated" ? hit : null;
  });
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (localPhotoUrl || !displayName.trim()) return;
    if (clientPhotoCache.has(cacheKey)) {
      const cached = clientPhotoCache.get(cacheKey) ?? null;
      if (cached && cached.source !== "local_curated") {
        const id = requestAnimationFrame(() => setRemotePhoto(cached));
        return () => cancelAnimationFrame(id);
      }
      return;
    }

    let cancelled = false;
    const params = new URLSearchParams({
      name: displayName,
      ...(destinationName ? { city: destinationName } : {}),
      ...(detail ? { location: detail } : {}),
    });
    fetch(`/api/places/photo?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { data?: PlacePhotoResult } | null) => {
        if (cancelled) return;
        const result = payload?.data ?? null;
        clientPhotoCache.set(cacheKey, result);
        if (result && result.status === "found" && result.url && result.source !== "local_curated") {
          setRemotePhoto(result);
        }
      })
      .catch(() => {
        if (!cancelled) {
          clientPhotoCache.set(cacheKey, null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, destinationName, detail, displayName, localPhotoUrl]);

  const activeUrl = !imgFailed
    ? localPhotoUrl || (remotePhoto?.status === "found" ? remotePhoto.url : null)
    : null;
  const activeSourceLabel = localPhotoUrl
    ? localPhotoTitle ?? "本地精选实景"
    : remotePhoto?.sourceLabel ?? visual.label;
  const isRemote = !localPhotoUrl && Boolean(activeUrl);

  return (
    <div
      className={`journal-spot-avatar ${activeUrl ? "has-photo" : `journal-spot-seal tone-${visual.kind}`}`}
      title={activeUrl ? `${displayName} · ${activeSourceLabel}` : `${displayName} · ${visual.label}`}
    >
      {activeUrl ? (
        <Image
          src={activeUrl}
          alt={displayName}
          fill
          sizes="72px"
          unoptimized={isRemote}
          referrerPolicy={isRemote ? "no-referrer" : undefined}
          className="object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <div className="journal-spot-seal-inner">
          <PlaceSealIcon kind={visual.kind} />
          <span>{visual.shortLabel}</span>
        </div>
      )}
      <span className="journal-spot-seq tabular-nums">{spotNumber}</span>
    </div>
  );
}

export function JournalBranchTimeline({
  sharedSegments,
  branches,
  memberName,
  destinationName,
  personal,
  viewerMemberId,
  lodging,
  onTogglePersonal,
  totalBranchCount,
}: {
  sharedSegments: TravelSegment[];
  branches: TravelBranch[];
  memberName: (id: string) => string;
  destinationName: string;
  personal: boolean;
  viewerMemberId?: string;
  lodging?: TripLodging | null;
  onTogglePersonal?: () => void;
  totalBranchCount?: number;
}) {
  const effectiveBranchCount = totalBranchCount ?? branches.length;
  const entries: TimelineEntry[] = [
    ...sharedSegments
      .filter(
        (s) => !personal || !viewerMemberId || s.participantIds.includes(viewerMemberId),
      )
      .map((s) => ({
        ...s,
        detail: s.location,
        branch: false as const,
      })),
    ...branches
      .filter(
        (b) => !personal || !viewerMemberId || b.participantIds.includes(viewerMemberId),
      )
      .map((b) => ({
        ...b,
        branch: true as const,
      })),
  ].sort((a, b) => a.startAt.localeCompare(b.startAt));

  const dayGroups: Array<{ dayLabel: string; items: TimelineEntry[] }> = [];
  for (const item of entries) {
    const label = groupDayKey(item.startAt);
    const last = dayGroups[dayGroups.length - 1];
    if (last && last.dayLabel === label) {
      last.items.push(item);
    } else {
      dayGroups.push({ dayLabel: label, items: [item] });
    }
  }

  let spotCounter = 0;
  const usedLocalUrls = new Set<string>();

  function renderEntryCard(item: TimelineEntry, isMergePoint: boolean) {
    const ticket = isTicketEntry(item);
    const { displayName, scheduleTag } = splitScheduleTitle(item.title);
    const trainCode = extractTrainCode(`${item.title} ${item.detail}`);
    const participantText = item.participantIds.map(memberName).join("、");

    if (ticket) {
      return (
        <article
          key={item.id}
          className={`ticket-stub-card ${item.branch ? "is-branch" : ""}`}
        >
          <div className="ticket-stub-main">
            <div className="ticket-stub-tags">
              <span className="ticket-time tabular-nums">
                {dateTime(item.startAt)} — {dateTime(item.endAt)}
              </span>
              <span
                className={`ticket-role-pill ${item.branch ? "branch" : "shared"}`}
              >
                {item.branch ? (
                  <>
                    <IconGitBranch size={11} />
                    个人分轨
                  </>
                ) : (
                  <>
                    <IconUsers size={11} />
                    {isMergePoint ? "全员汇合" : "全员同行"}
                  </>
                )}
              </span>
            </div>
            <h3>{displayName}</h3>
            <p className="ticket-detail">
              {item.detail} · {participantText}
            </p>
          </div>

          <div className="ticket-stub-divider" aria-hidden="true" />

          <div className="ticket-stub-right tabular-nums">
            <IconTrain size={16} />
            <strong>{trainCode ?? (item.branch ? "分轨班次" : "主干班次")}</strong>
            <small>{item.branch ? "独立核对" : "统一行程"}</small>
          </div>
        </article>
      );
    }

    spotCounter += 1;
    const localMatch = matchLocalPlacePhoto({
      name: displayName,
      location: item.detail,
      city: destinationName,
      usedUrls: usedLocalUrls,
    });
    return (
      <article
        key={item.id}
        className={`journal-spot-card ${item.branch ? "is-branch" : ""}`}
      >
        <JournalSpotAvatar
          key={`${item.id}-${displayName}-${localMatch?.url ?? "remote"}`}
          displayName={displayName}
          detail={item.detail}
          destinationName={destinationName}
          localPhotoUrl={localMatch?.url ?? null}
          localPhotoTitle={localMatch?.title ?? null}
          spotNumber={spotCounter}
        />
        <div className="journal-spot-content">
          <div className="journal-spot-meta">
            <span className="ticket-time tabular-nums">
              {dateTime(item.startAt)} — {dateTime(item.endAt)}
            </span>
            {scheduleTag && (
              <span className="journal-schedule-tag">{scheduleTag}</span>
            )}
            {isMergePoint && (
              <span className="merge-point-pill">
                <IconUsers size={11} />
                全员汇合
              </span>
            )}
            <span className="journal-spot-loc">
              <IconMapPin size={12} />
              {item.detail}
            </span>
          </div>
          <h3>{displayName}</h3>
          <p>同行：{participantText}</p>
        </div>
      </article>
    );
  }

  return (
    <div className="journal-timeline-root">
      {(onTogglePersonal || effectiveBranchCount > 0 || lodging) && (
        <div className="timeline-lens-bar">
          <div className="timeline-lens-info">
            {effectiveBranchCount > 0 && (
              <span className="lens-badge is-branch">
                <IconGitBranch size={12} />
                含 {effectiveBranchCount} 条个人分轨 · 求同存异再汇合
              </span>
            )}
            {lodging && (
              <span className="lens-badge is-lodging">
                🏨 每日锚点：{lodging.name}
              </span>
            )}
          </div>
          {onTogglePersonal && (
            <button
              type="button"
              className="timeline-lens-toggle"
              onClick={onTogglePersonal}
            >
              {personal ? "切回全员主干+分轨" : "只看与我相关"}
            </button>
          )}
        </div>
      )}

      {dayGroups.map((group, groupIdx) => {
        // 把连续的个人分轨聚合成可视化分叉泳道，并在后续全员节点标注“汇合”
        const blocks: Array<
          | { kind: "shared"; item: TimelineEntry; isMergePoint: boolean }
          | { kind: "fork"; items: TimelineEntry[] }
        > = [];
        let sawForkInDay = false;
        for (const item of group.items) {
          if (item.branch) {
            const last = blocks[blocks.length - 1];
            if (last && last.kind === "fork") {
              last.items.push(item);
            } else {
              blocks.push({ kind: "fork", items: [item] });
            }
            sawForkInDay = true;
          } else {
            blocks.push({
              kind: "shared",
              item,
              isMergePoint: sawForkInDay,
            });
            sawForkInDay = false;
          }
        }

        return (
          <div className="journal-day-group" key={group.dayLabel}>
            <div className="journal-day-header">
              <span className="journal-day-badge tabular-nums">
                Day {groupIdx + 1} · {group.dayLabel}
              </span>
              <span className="journal-day-sub">
                {groupIdx === 0 ? "共同集结与核心探索" : "自由漫游与分轨返程"}
              </span>
            </div>

            <div className="journal-spine">
              {lodging && (
                <div className="journal-node is-lodging-anchor">
                  <span className="journal-node-dot" aria-hidden="true" />
                  <div className="lodging-anchor-chip">
                    <strong>🏨 从「{lodging.name}」出发</strong>
                    <span>{lodging.address}</span>
                  </div>
                </div>
              )}

              {blocks.map((block, blockIdx) => {
                if (block.kind === "fork") {
                  return (
                    <div
                      key={`fork-${group.dayLabel}-${blockIdx}`}
                      className="journal-node is-fork-group"
                    >
                      <span className="journal-node-dot" aria-hidden="true" />
                      <div className="journal-fork-band">
                        <div className="journal-fork-label">
                          <IconGitBranch size={13} />
                          <span>
                            并行分轨 · {block.items.length} 条独立安排（互不强绑）
                          </span>
                        </div>
                        <div className="journal-fork-lanes">
                          {block.items.map((branchItem) =>
                            renderEntryCard(branchItem, false),
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={block.item.id}
                    className={`journal-node ${block.isMergePoint ? "is-merge-point" : ""}`}
                  >
                    <span className="journal-node-dot" aria-hidden="true" />
                    {renderEntryCard(block.item, block.isMergePoint)}
                  </div>
                );
              })}

              {lodging && (
                <div className="journal-node is-lodging-anchor">
                  <span className="journal-node-dot" aria-hidden="true" />
                  <div className="lodging-anchor-chip is-return">
                    <strong>🏨 返回「{lodging.name}」休息</strong>
                    <span>减少折返，早出晚归更轻松</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export const PRESET_PREFERENCES = ["看海日落", "少爬山", "咖啡探店", "地道小吃", "避雨室内备选"];
export const PRESET_CONSTRAINTS = [
  "周日 20:00 前必须到家",
  "周日 21:00 后才能返程",
  "不接受红眼早班车",
  "希望住得干净安静",
];

const AVATAR_TONES = [
  { label: "张", bg: "#e8eff1", fg: "#2f5a67" },
  { label: "林", bg: "#f9e3dc", fg: "#b84a39" },
  { label: "王", bg: "#e2efe8", fg: "#2a6f5b" },
  { label: "陈", bg: "#f4eadc", fg: "#9a5b2c" },
  { label: "周", bg: "#e5e8f4", fg: "#465588" },
  { label: "李", bg: "#efe5f2", fg: "#70497d" },
];

export function RouteBoardingTicket({
  origin,
  onOriginChange,
  originInvalid,
  destination,
  onDestinationChange,
  destinationInputRef,
  originPlaceholder = "例如：北京",
  destinationPlaceholder = "青岛 / 待定",
}: {
  origin: string;
  onOriginChange: (next: string) => void;
  originInvalid?: boolean;
  destination: string;
  onDestinationChange: (next: string) => void;
  destinationInputRef?: RefObject<HTMLInputElement | null>;
  originPlaceholder?: string;
  destinationPlaceholder?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const arcPathId = `ticket-arc-${uid}`;
  const originCode = resolveOriginCode(origin);
  const destTrimmed = destination.trim();
  const destStamp = destTrimmed ? resolveScenicCityStamp(destTrimmed) : null;
  const destCode = destStamp && destTrimmed.includes(destStamp.city)
    ? destStamp.code
    : destTrimmed
      ? "DEST"
      : "TBD";

  return (
    <div className="composer-boarding-ticket">
      <div className="ticket-station ticket-station-origin">
        <span className="ticket-station-kicker">出发地</span>
        <input
          name="origin"
          required
          value={origin}
          aria-invalid={originInvalid}
          placeholder={originPlaceholder}
          className="ticket-station-input"
          onChange={(e) => onOriginChange(e.target.value)}
        />
        <span className="ticket-station-code tabular-nums">{originCode} · ORIGIN</span>
      </div>

      <div className="ticket-flight-bridge" aria-hidden="true">
        <svg className="ticket-flight-svg" viewBox="0 0 180 48" fill="none">
          <path
            id={arcPathId}
            d="M 12 34 Q 90 4 168 34"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
          <circle cx="12" cy="34" r="3" fill="currentColor" />
          <circle cx="168" cy="34" r="3" fill="currentColor" />
          <g className="ticket-plane-glyph">
            <path
              d="M -6 -3.5 L 7 0 L -6 3.5 L -3.5 0 Z"
              fill="currentColor"
            />
            <animateMotion dur="4.2s" repeatCount="indefinite" rotate="auto">
              <mpath href={`#${arcPathId}`} />
            </animateMotion>
          </g>
        </svg>
        <span className="ticket-bridge-caption">双休日直达 / 高铁漫游</span>
      </div>

      <div className="ticket-station ticket-station-dest">
        <span className="ticket-station-kicker">目的地偏好</span>
        <input
          ref={destinationInputRef}
          name="destination"
          value={destination}
          placeholder={destinationPlaceholder}
          className="ticket-station-input"
          onChange={(e) => onDestinationChange(e.target.value)}
        />
        <span className="ticket-station-code tabular-nums">{destCode} · GOAL</span>
      </div>
    </div>
  );
}

export function TravelerAvatarStepper({
  count,
  onChange,
  invalid,
  label = "同行人数",
}: {
  count: number;
  onChange: (next: number) => void;
  invalid?: boolean;
  label?: string;
}) {
  const safeCount = Math.max(1, Math.min(50, Math.round(count) || 1));
  const visibleAvatars = Math.min(safeCount, 6);
  const extraCount = Math.max(0, safeCount - 6);

  return (
    <div className="composer-people-field">
      <span className="composer-field-caption">{label}</span>
      <div className="composer-people-stepper">
        <button
          type="button"
          className="composer-stepper-circle"
          aria-label="减少同行人数"
          disabled={safeCount <= 1}
          onClick={() => onChange(Math.max(1, safeCount - 1))}
        >
          −
        </button>

        <div className="composer-avatar-cluster" aria-hidden="true">
          {Array.from({ length: visibleAvatars }).map((_, idx) => {
            const tone = AVATAR_TONES[idx % AVATAR_TONES.length];
            return (
              <span
                key={idx}
                className="composer-avatar-bubble"
                style={{ backgroundColor: tone.bg, color: tone.fg }}
              >
                {tone.label}
              </span>
            );
          })}
          {extraCount > 0 && (
            <span className="composer-avatar-bubble is-extra tabular-nums">
              +{extraCount}
            </span>
          )}
        </div>

        <label className="composer-count-readout">
          <input
            type="number"
            name="count"
            min={1}
            max={50}
            required
            value={safeCount}
            aria-invalid={invalid}
            aria-label={label}
            className="composer-count-input tabular-nums"
            onChange={(e) => {
              const next = Number(e.target.value);
              onChange(Number.isFinite(next) && next >= 1 ? Math.min(50, Math.round(next)) : 1);
            }}
          />
          <span>人</span>
        </label>

        <button
          type="button"
          className="composer-stepper-circle"
          aria-label="增加同行人数"
          disabled={safeCount >= 50}
          onClick={() => onChange(Math.min(50, safeCount + 1))}
        >
          +
        </button>
      </div>
    </div>
  );
}

export function PrivacyBudgetSlider({
  value,
  onChange,
  placeholder = "可留空",
  label = "个人预算",
  privacyBadge = "仅本人可见",
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  label?: string;
  privacyBadge?: string;
}) {
  const numericVal = Number(value);
  const hasValue = value.trim() !== "" && Number.isFinite(numericVal) && numericVal >= 0;
  const sliderVal = hasValue ? Math.min(3000, Math.max(0, numericVal)) : 0;

  return (
    <div className="composer-budget-field">
      <div className="composer-budget-head">
        <span className="composer-field-caption">{label}</span>
        <span className="composer-privacy-pill">
          <IconShield size={12} />
          {privacyBadge}
        </span>
      </div>

      <div className="composer-budget-row">
        <input
          type="range"
          min={0}
          max={3000}
          step={50}
          value={sliderVal}
          data-empty={!hasValue}
          aria-label={`${label}滑块`}
          className="composer-budget-range"
          onChange={(e) => {
            const next = Number(e.target.value);
            onChange(next === 0 ? "" : String(next));
          }}
        />
        <label className="composer-budget-number">
          <span aria-hidden="true">¥</span>
          <input
            name="budget"
            type="number"
            min={0}
            step="0.01"
            value={value}
            placeholder={placeholder}
            aria-label={`${label}（元）`}
            className="composer-budget-input tabular-nums"
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      </div>
    </div>
  );
}

const STAMP_PAGE_0 = SCENIC_CITY_STAMPS.slice(0, 6);
const STAMP_PAGE_1 = SCENIC_CITY_STAMPS.slice(6, 12);

export function JourneyComposerPreview({
  origin,
  destination,
  memberCount,
  onPickDestination,
  title,
  organizerName,
  startAt,
  endAt,
  budget,
  preferences,
}: {
  origin: string;
  destination: string;
  memberCount: number;
  onPickDestination: (city: string) => void;
  title?: string;
  organizerName?: string;
  startAt?: string;
  endAt?: string;
  budget?: string;
  preferences?: string;
}) {
  const [stampPage, setStampPage] = useState<0 | 1>(0);
  const displayDest = destination.trim() || "青岛";
  const activeStamp = resolveScenicCityStamp(displayDest);
  const visibleStamps = stampPage === 0 ? STAMP_PAGE_0 : STAMP_PAGE_1;

  const daysCount = (() => {
    if (!startAt || !endAt) return 2;
    const s = startAt.slice(0, 10);
    const e = endAt.slice(0, 10);
    const diff = Math.round(
      (new Date(e).getTime() - new Date(s).getTime()) / 86_400_000,
    );
    return Number.isFinite(diff) && diff >= 0 ? diff + 1 : 2;
  })();

  return (
    <aside className="composer-visual-stage" aria-label="目的地实景明信片与行程摘要">
      <RealScenicArchStage
        destinationName={displayDest}
        originName={origin}
        memberCount={memberCount}
        priority
      />

      <div className="scenic-postage-section">
        <div className="scenic-postage-head">
          <span>点选实景邮票切换目的地</span>
          <button
            type="button"
            className="scenic-rotate-btn"
            onClick={() => setStampPage((prev) => (prev === 0 ? 1 : 0))}
          >
            <IconRefresh size={13} />
            <span>换一批实景</span>
          </button>
        </div>

        <div className="scenic-postage-grid">
          {visibleStamps.map((item, idx) => {
            const isSelected = activeStamp.file === item.file && Boolean(destination.trim() || item.city === "青岛");
            return (
              <button
                key={`${stampPage}-${item.file}-${idx}`}
                type="button"
                className={
                  isSelected
                    ? "scenic-postage-stamp is-selected"
                    : "scenic-postage-stamp"
                }
                onClick={() => onPickDestination(item.city)}
              >
                <span className="scenic-postage-thumb">
                  <Image
                    src={item.file}
                    alt={item.landmark}
                    fill
                    sizes="(max-width: 768px) 30vw, 130px"
                    className="object-cover"
                  />
                </span>
                <span className="scenic-postage-city">{item.chipLabel ?? item.city}</span>
              </button>
            );
          })}
        </div>
      </div>

      <section className="composer-live-summary" aria-label="实时行程摘要">
        <div className="composer-live-summary-head">
          <h3>行程摘要</h3>
          <span className="pill tabular-nums">{daysCount} 天 · {memberCount} 人</span>
        </div>
        <dl className="composer-summary-list tabular-nums">
          <div>
            <dt>行程名称</dt>
            <dd>{title?.trim() || `${origin.trim() || "北京"} → ${displayDest}`}</dd>
          </div>
          <div>
            <dt>发起人与人数</dt>
            <dd>{organizerName?.trim() || "待填昵称"} 等 {memberCount} 位同伴</dd>
          </div>
          <div>
            <dt>出行档期</dt>
            <dd>
              {startAt && endAt
                ? `${startAt.slice(5, 10)} 至 ${endAt.slice(5, 10)}`
                : "待选日期"}
            </dd>
          </div>
          <div>
            <dt>个人预算</dt>
            <dd>{budget?.trim() ? `约 ¥${budget.trim()}/人（保密）` : "暂未设上限"}</dd>
          </div>
          {preferences?.trim() && (
            <div>
              <dt>共同偏好</dt>
              <dd>{preferences.trim()}</dd>
            </div>
          )}
        </dl>
      </section>
    </aside>
  );
}
