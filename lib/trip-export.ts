import type {
  CostLedgerResponse,
  FinalTripPlan,
  TripTaskItem,
  TripWorkspaceV04,
} from "@/types/trip";

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function toIcsUtc(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  }
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatCny(cents: number): string {
  return `¥${(cents / 100).toFixed(2).replace(/\.00$/, "")}`;
}

function formatChinaTime(iso: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function generateTripIcs(params: {
  final: FinalTripPlan;
  workspace: TripWorkspaceV04 | null;
  personalOnly: boolean;
  viewerMemberId: string;
}): string {
  const { final, workspace, personalOnly, viewerMemberId } = params;
  const nowStamp = toIcsUtc(new Date().toISOString());
  const segments = final.sharedSegments.filter(
    (seg) => !personalOnly || seg.participantIds.includes(viewerMemberId),
  );
  const branches = final.branches.filter(
    (br) => !personalOnly || br.participantIds.includes(viewerMemberId),
  );

  const calName = personalOnly
    ? `${final.title}（我的行程）`
    : `${final.title}（全员行程）`;

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//WeekendTripAssistant//ZH-CN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
    "X-WR-TIMEZONE:Asia/Shanghai",
  ];

  const memberName = (id: string) =>
    workspace?.members.find((m) => m.id === id)?.name ?? id;

  const sequence = Math.max(0, final.version - 1);

  for (const seg of segments) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${escapeIcsText(`${final.tripId}-seg-${seg.id}@weekend-trip`)}`,
      `SEQUENCE:${sequence}`,
      `DTSTAMP:${nowStamp}`,
      `LAST-MODIFIED:${nowStamp}`,
      `DTSTART:${toIcsUtc(seg.startAt)}`,
      `DTEND:${toIcsUtc(seg.endAt)}`,
      `SUMMARY:${escapeIcsText(seg.title)}`,
      `LOCATION:${escapeIcsText(seg.location)}`,
      `DESCRIPTION:${escapeIcsText(`参与成员：${seg.participantIds.map(memberName).join("、")}`)}`,
      "BEGIN:VALARM",
      "TRIGGER:-PT30M",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText(`30分钟后出发：${seg.title}`)}`,
      "END:VALARM",
      "END:VEVENT",
    );
  }

  for (const br of branches) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${escapeIcsText(`${final.tripId}-br-${br.id}@weekend-trip`)}`,
      `SEQUENCE:${sequence}`,
      `DTSTAMP:${nowStamp}`,
      `LAST-MODIFIED:${nowStamp}`,
      `DTSTART:${toIcsUtc(br.startAt)}`,
      `DTEND:${toIcsUtc(br.endAt)}`,
      `SUMMARY:${escapeIcsText(`【个人分支】${br.title}`)}`,
      `DESCRIPTION:${escapeIcsText(`${br.detail}｜成员：${br.participantIds.map(memberName).join("、")}`)}`,
      "BEGIN:VALARM",
      "TRIGGER:-PT30M",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText(`30分钟后分支安排：${br.title}`)}`,
      "END:VALARM",
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

/**
 * Generates a concise, privacy-safe voice briefing suitable for Bluetooth
 * earphones (e.g., OPPO Enco) or hands-free transit reminders.
 * Strictly excludes personal budgets, private objections, and sensitive IDs.
 */
export function generateLowSensitivityVoiceBriefing(params: {
  final: FinalTripPlan;
  workspace: TripWorkspaceV04 | null;
  weatherSummary?: string | null;
  nowMs?: number;
}): string {
  const { final, weatherSummary, nowMs = Date.now() } = params;
  const upcoming = [...final.sharedSegments]
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
    .find((seg) => Date.parse(seg.endAt) >= nowMs) ?? final.sharedSegments[0];

  const parts: string[] = [`${final.title}，当前版本 v${final.version}。`];
  if (upcoming) {
    parts.push(
      `下一站：${formatChinaTime(upcoming.startAt)} ${upcoming.title}，地点在 ${upcoming.location}。`,
    );
  } else {
    parts.push("当前暂无待出发的共同节点。");
  }
  if (weatherSummary?.trim()) {
    parts.push(`天气提示：${weatherSummary.trim()}。`);
  }
  return parts.join("");
}

export function generateWechatBroadcastText(params: {
  final: FinalTripPlan;
  workspace: TripWorkspaceV04 | null;
  tasks?: TripTaskItem[];
  ledger?: CostLedgerResponse | null;
  weatherSummary?: string | null;
}): string {
  const { final, workspace, tasks, ledger, weatherSummary } = params;
  const memberName = (id: string | null) => {
    if (!id) return "待认领";
    return workspace?.members.find((m) => m.id === id)?.name ?? id;
  };

  const lines: string[] = [
    `【${final.title} · 行前播报 v${final.version}】`,
  ];
  if (workspace) {
    lines.push(
      `出发：${workspace.trip.origin} → ${workspace.trip.destinationPreference ?? "目的地"}`,
      `时间：${formatChinaTime(workspace.trip.startAt)} — ${formatChinaTime(workspace.trip.endAt)}（共 ${workspace.members.length} 人）`,
    );
  }
  if (weatherSummary) {
    lines.push(`天气：${weatherSummary}`);
  }

  lines.push("", "📍 核心行程：");
  for (const seg of final.sharedSegments) {
    lines.push(
      `- ${formatChinaTime(seg.startAt)} ${seg.title}（${seg.location}）`,
    );
  }

  if (final.branches.length > 0) {
    lines.push("", "🔀 个人分支：");
    for (const br of final.branches) {
      lines.push(
        `- ${br.participantIds.map(memberName).join("、")}：${br.title}（${formatChinaTime(br.startAt)}）`,
      );
    }
  }

  const taskList =
    tasks && tasks.length > 0
      ? tasks
      : final.tasks.map((t) => ({
          id: t.id,
          title: t.title,
          ownerMemberId: t.ownerMemberId,
          dueAt: t.dueAt,
          status: t.status,
          updatedAt: "",
        }));
  if (taskList.length > 0) {
    lines.push("", "🧳 分工清单：");
    for (const t of taskList) {
      const flag = t.status === "done" ? "✅" : "⬜";
      lines.push(`- ${flag} ${t.title}（${memberName(t.ownerMemberId)}）`);
    }
  }

  lines.push(
    "",
    `💰 费用预计：团队总计 ${formatCny(final.totals.teamTotalCents)}`,
  );
  for (const entry of final.totals.memberTotals) {
    lines.push(`- ${memberName(entry.memberId)}：${formatCny(entry.costCents)}`);
  }

  if (ledger?.settlement && ledger.settlement.transfers.length > 0) {
    const settledSet = new Set(ledger.settledTransferKeys ?? []);
    lines.push("", "🔁 AA 结算（最少次数转账）：");
    for (const tr of ledger.settlement.transfers) {
      const key = `${tr.fromMemberId}->${tr.toMemberId}:${tr.amountCents}`;
      const statusText = settledSet.has(key) ? "（已结清）" : "";
      lines.push(
        `- ${memberName(tr.fromMemberId)} → ${memberName(tr.toMemberId)}：${formatCny(tr.amountCents)}${statusText}`,
      );
    }
  }

  lines.push("", "祝大家周末玩得开心，出发前请再次核对天气与车次信息！");
  return lines.join("\n");
}

export function renderTripPosterSvg(params: {
  final: FinalTripPlan;
  workspace: TripWorkspaceV04 | null;
  weatherSummary?: string | null;
}): string {
  const { final, workspace, weatherSummary } = params;
  const stops = final.sharedSegments.slice(0, 8);
  const width = 760;
  const height = 420 + stops.length * 64 + 140;

  const stopRows = stops
    .map((seg, idx) => {
      const y = 320 + idx * 64;
      return `
  <g transform="translate(56, ${y})">
    <circle cx="10" cy="18" r="7" fill="#c76d50" />
    ${idx < stops.length - 1 ? `<line x1="10" y1="26" x2="10" y2="66" stroke="#d9cfc3" stroke-width="2" stroke-dasharray="4 4" />` : ""}
    <text x="34" y="14" font-size="13" fill="#7d6e60" font-family="sans-serif">${escapeXml(formatChinaTime(seg.startAt))} — ${escapeXml(formatChinaTime(seg.endAt))}</text>
    <text x="34" y="36" font-size="18" font-weight="600" fill="#231f1b" font-family="serif">${escapeXml(seg.title.slice(0, 26))}</text>
    <text x="580" y="34" text-anchor="end" font-size="13" fill="#7d6e60" font-family="sans-serif">${escapeXml(seg.location.slice(0, 14))}</text>
  </g>`;
    })
    .join("");

  const footerY = 340 + stops.length * 64;
  const memberCount = workspace?.members.length ?? final.totals.memberTotals.length;
  const perPersonCents =
    memberCount > 0
      ? Math.round(final.totals.teamTotalCents / memberCount)
      : final.totals.teamTotalCents;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#f6f1ea" />
  <rect x="28" y="28" width="${width - 56}" height="${height - 56}" rx="22" fill="#fffdf9" stroke="#e4dad0" stroke-width="1.5" />
  <text x="56" y="82" font-size="13" letter-spacing="2" fill="#a0604a" font-family="sans-serif">WEEKEND JOURNAL · VERSION ${final.version}</text>
  <text x="56" y="132" font-size="34" font-weight="700" fill="#1e1a16" font-family="serif">${escapeXml(final.title.slice(0, 20))}</text>
  <text x="56" y="170" font-size="15" fill="#6f6255" font-family="sans-serif">${escapeXml(
    workspace
      ? `${workspace.trip.origin} → ${workspace.trip.destinationPreference ?? "目的地"} · ${memberCount} 人同行`
      : `${memberCount} 人同行`,
  )}</text>
  ${
    weatherSummary
      ? `<rect x="56" y="196" width="${width - 112}" height="40" rx="10" fill="#f3ede4" />
  <text x="72" y="221" font-size="13" fill="#5e5246" font-family="sans-serif">${escapeXml(weatherSummary.slice(0, 44))}</text>`
      : ""
  }
  <text x="56" y="286" font-size="14" font-weight="600" fill="#8b7a69" font-family="sans-serif">行程时间轴</text>
  <line x1="56" y1="298" x2="${width - 56}" y2="298" stroke="#ebe2d7" stroke-width="1" />
  ${stopRows}
  <rect x="56" y="${footerY}" width="${width - 112}" height="96" rx="14" fill="#f6f1ea" />
  <text x="80" y="${footerY + 38}" font-size="13" fill="#7d6e60" font-family="sans-serif">团队预计总费用</text>
  <text x="80" y="${footerY + 72}" font-size="26" font-weight="700" fill="#231f1b" font-family="serif">${escapeXml(formatCny(final.totals.teamTotalCents))}</text>
  <text x="${width - 80}" y="${footerY + 38}" text-anchor="end" font-size="13" fill="#7d6e60" font-family="sans-serif">人均参考</text>
  <text x="${width - 80}" y="${footerY + 72}" text-anchor="end" font-size="24" font-weight="700" fill="#c76d50" font-family="serif">${escapeXml(formatCny(perPersonCents))}</text>
  <text x="${width / 2}" y="${height - 52}" text-anchor="middle" font-size="12" fill="#9d9082" font-family="sans-serif">由周末共创旅行助手生成 · 票价与天气以官方平台最新信息为准</text>
</svg>`;
}
