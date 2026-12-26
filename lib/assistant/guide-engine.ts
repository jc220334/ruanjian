import type {
  AssistantPageType,
  GuideEngineInput,
  GuideSnapshot,
  GuideStage,
  GuideTask,
  PetMood,
} from "./types";

const TRIP_SUBPAGES = new Set<string>([
  "join",
  "collaborate",
  "materials",
  "negotiation",
  "map",
  "plans",
  "plan",
  "live",
  "transport",
]);

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function parseAssistantRoute(pathname: string): {
  pageType: AssistantPageType;
  tripId: string | null;
} {
  const clean = pathname.split("?")[0]?.split("#")[0] ?? "/";
  const normalized = clean.length > 1 ? clean.replace(/\/+$/, "") : clean;

  if (normalized === "/") {
    return { pageType: "home", tripId: null };
  }
  if (normalized === "/trips/new") {
    return { pageType: "new", tripId: null };
  }

  const tripSubMatch = normalized.match(/^\/trips\/([^/]+)\/([^/]+)$/);
  if (tripSubMatch) {
    const rawId = tripSubMatch[1];
    const sub = tripSubMatch[2];
    if (TRIP_SUBPAGES.has(sub)) {
      return {
        pageType: sub as AssistantPageType,
        tripId: safeDecode(rawId),
      };
    }
  }

  const canvasMatch = normalized.match(/^\/trip\/([^/]+)$/);
  if (canvasMatch) {
    return { pageType: "canvas", tripId: safeDecode(canvasMatch[1]) };
  }

  const shareMatch = normalized.match(/^\/share\/([^/]+)$/);
  if (shareMatch) {
    return { pageType: "share", tripId: safeDecode(shareMatch[1]) };
  }

  return { pageType: "other", tripId: null };
}

const PAGE_META: Record<AssistantPageType, { title: string; tip: string }> = {
  home: {
    title: "漫游志首页",
    tip: "选一条灵感路线直接出发，或发起一场多人周末行，邀请朋友一起把吃住行定好。",
  },
  new: {
    title: "发起新旅行",
    tip: "填好出发地、人数和大概日期就能建团，建好后把邀请链接发到群里即可。",
  },
  join: {
    title: "加入同行",
    tip: "填一个大家认识的昵称就能进团；预算和忌口只有你和 AI 知道，放心加入。",
  },
  collaborate: {
    title: "共识板",
    tip: "这里是大家汇总时间偏好、设置个人预算和协调小分歧的地方，组织者还能在这里定下共同住宿。",
  },
  materials: {
    title: "导入群聊与截图",
    tip: "把群里零散的聊天记录或截图丢进来，AI 会帮大家整理成待本人确认的需求卡片。",
  },
  negotiation: {
    title: "私密协商与决策",
    tip: "不方便在群里直说的预算、体力或时间底线写在这里，原文仅你自己可见。",
  },
  map: {
    title: "地图选景点",
    tip: "在地图上挑想去的点位并看通勤时间，选好后生成方案时会优先帮大家串成顺路路线。",
  },
  plans: {
    title: "候选方案与投票",
    tip: "这里有省钱、平衡和宽松体验三套备选，花 30 秒点个表态，组织者就能拍板定稿。",
  },
  plan: {
    title: "最终行程单",
    tip: "这是大家确认发布的正式日程，包含共享账本、天气提醒和出行分工。",
  },
  live: {
    title: "行中调整",
    tip: "遇到下雨、延误或有人提前离开时，在这里发起变更，受影响的朋友确认后再发布新版。",
  },
  transport: {
    title: "交通凭证",
    tip: "上传车票或航班截图核对时间，避免出现集合时间撞车或买错车次。",
  },
  canvas: {
    title: "地图画布工作台",
    tip: "左侧拖顺序、右侧看地图联动，想微调某天节奏也可以直接问 AI 帮忙重排。",
  },
  share: {
    title: "分享游记",
    tip: "纯净分享视图。",
  },
  other: {
    title: "漫游向导",
    tip: "跟着右上角导航或随时叫小鸥，我帮你把下一步理得明明白白。",
  },
};

function isTripFlowPage(pageType: AssistantPageType): boolean {
  return (
    pageType === "join" ||
    pageType === "collaborate" ||
    pageType === "materials" ||
    pageType === "negotiation" ||
    pageType === "map" ||
    pageType === "plans" ||
    pageType === "plan" ||
    pageType === "live" ||
    pageType === "transport"
  );
}

function buildStages(params: {
  pageType: AssistantPageType;
  hasSignalsOrPrefs: boolean;
  hasLodgingOrPlans: boolean;
  hasPlans: boolean;
  currentVersion: number;
  hasUnreadUpdates: boolean;
}): GuideStage[] {
  const {
    pageType,
    hasSignalsOrPrefs,
    hasLodgingOrPlans,
    hasPlans,
    currentVersion,
    hasUnreadUpdates,
  } = params;

  const published = currentVersion > 0;
  const inLive =
    pageType === "live" || pageType === "transport" || hasUnreadUpdates;

  let currentIdx = 0;
  if (published && inLive) {
    currentIdx = 4;
  } else if (published) {
    currentIdx = 3;
  } else if (hasPlans) {
    currentIdx = 2;
  } else if (hasSignalsOrPrefs && !hasLodgingOrPlans) {
    currentIdx = 1;
  } else if (hasSignalsOrPrefs) {
    currentIdx = 2;
  } else {
    currentIdx = 0;
  }

  const defs = [
    { id: "collect", label: "收集需求" },
    { id: "anchor", label: "住宿与景点" },
    { id: "vote", label: "方案投票" },
    { id: "final", label: "最终行程" },
    { id: "live", label: "行中协作" },
  ];

  return defs.map((def, idx) => ({
    id: def.id,
    label: def.label,
    status:
      idx < currentIdx ? "done" : idx === currentIdx ? "current" : "upcoming",
  }));
}

function buildQuickLinks(
  root: string,
  pageType: AssistantPageType,
  role: "organizer" | "member",
  currentVersion: number,
): GuideSnapshot["quickLinks"] {
  if (role === "organizer") {
    const links: GuideSnapshot["quickLinks"] = [
      {
        label: "共识板",
        href: `${root}/collaborate`,
        active: pageType === "collaborate",
      },
      {
        label: "地图选点",
        href: `${root}/map`,
        active: pageType === "map",
      },
      {
        label: "候选方案",
        href: `${root}/plans`,
        active: pageType === "plans",
      },
      {
        label: currentVersion > 0 ? "最终行程" : "私密协商",
        href: currentVersion > 0 ? `${root}/plan` : `${root}/negotiation`,
        active:
          currentVersion > 0
            ? pageType === "plan"
            : pageType === "negotiation",
      },
    ];
    return links;
  }

  return [
    {
      label: "共识板",
      href: `${root}/collaborate`,
      active: pageType === "collaborate",
    },
    {
      label: "私密协商",
      href: `${root}/negotiation`,
      active: pageType === "negotiation",
    },
    {
      label: "方案投票",
      href: `${root}/plans`,
      active: pageType === "plans",
    },
    ...(currentVersion > 0
      ? [
          {
            label: "看行程单",
            href: `${root}/plan`,
            active: pageType === "plan",
          },
        ]
      : []),
  ];
}

function computeBubble(params: {
  muted: boolean;
  tripId: string | null;
  pageType: AssistantPageType;
  highUndone: GuideTask[];
  customText?: string;
}): { bubbleKey: string | null; bubbleText: string | null } {
  const { muted, tripId, pageType, highUndone, customText } = params;
  if (muted || highUndone.length === 0) {
    return { bubbleKey: null, bubbleText: null };
  }
  const top = highUndone[0];
  return {
    bubbleKey: `${tripId ?? "global"}:${pageType}:${top.id}`,
    bubbleText: customText ?? `嘎~ 还差一步：${top.title}`,
  };
}

export function buildGuideSnapshot(input: GuideEngineInput): GuideSnapshot {
  const {
    pageType,
    tripId,
    authenticated,
    member,
    workspace,
    plans,
    negotiation,
    notifications,
    muted,
  } = input;

  if (pageType === "share") {
    return {
      visible: false,
      roleLabel: "漫游向导",
      isTripContext: false,
      role: "guest",
      mood: "sleep",
      pendingCount: 0,
      allDoneForRole: false,
      celebrationBanner: null,
      pageTitle: PAGE_META.share.title,
      pageTip: PAGE_META.share.tip,
      stages: [],
      primaryTask: null,
      tasks: [],
      bubbleKey: null,
      bubbleText: null,
      quickLinks: [],
    };
  }

  const meta = PAGE_META[pageType] ?? PAGE_META.other;

  // Non-trip pages: gentle low-pressure guidance
  if (!isTripFlowPage(pageType) || !tripId) {
    const quickLinks: GuideSnapshot["quickLinks"] =
      pageType === "home"
        ? [
            { label: "发起新旅行", href: "/trips/new" },
            { label: "五人示例", href: "/trips/demo-five-person/collaborate" },
          ]
        : pageType === "new"
          ? [{ label: "回到首页", href: "/" }]
          : pageType === "canvas" && tripId
            ? [
                {
                  label: "分享游记",
                  href: `/share/${encodeURIComponent(tripId)}`,
                },
                { label: "回到首页", href: "/" },
              ]
            : [{ label: "回到首页", href: "/" }];

    return {
      visible: true,
      roleLabel: "漫游向导",
      isTripContext: false,
      role: "guest",
      mood: muted ? "sleep" : "idle",
      pendingCount: 0,
      allDoneForRole: false,
      celebrationBanner: null,
      pageTitle: meta.title,
      pageTip: meta.tip,
      stages: [],
      primaryTask: null,
      tasks: [],
      bubbleKey: null,
      bubbleText: null,
      quickLinks,
    };
  }

  const root = `/trips/${encodeURIComponent(tripId)}`;

  // Join page or unauthenticated visitor on a trip route
  if (pageType === "join" || (!authenticated && !member) || !workspace || !member) {
    const joinTask: GuideTask = {
      id: "guest-join",
      title: pageType === "join" ? "填昵称加入这次旅行" : "先加入或恢复成员身份",
      detail:
        pageType === "join"
          ? "输入大家熟悉的称呼即可进团，预算稍后可悄悄填写。"
          : "打开邀请链接加入团队，或使用恢复码找回自己的会话。",
      done: false,
      priority: "high",
      actionLabel: pageType === "join" ? "去填写" : "查看提示",
      target: pageType === "join" ? {} : { href: `${root}/collaborate` },
    };
    const bubble = computeBubble({
      muted,
      tripId,
      pageType,
      highUndone: [joinTask],
      customText: "先填昵称加入这次旅行，小鸥带你快速上手~",
    });

    return {
      visible: true,
      roleLabel: "未加入访客",
      isTripContext: true,
      role: "guest",
      mood: muted ? "sleep" : "todo",
      pendingCount: 1,
      allDoneForRole: false,
      celebrationBanner: null,
      pageTitle: meta.title,
      pageTip: meta.tip,
      stages: buildStages({
        pageType,
        hasSignalsOrPrefs: false,
        hasLodgingOrPlans: false,
        hasPlans: false,
        currentVersion: 0,
        hasUnreadUpdates: false,
      }),
      primaryTask: joinTask,
      tasks: [joinTask],
      bubbleKey: bubble.bubbleKey,
      bubbleText: bubble.bubbleText,
      quickLinks: [],
    };
  }

  // Authenticated trip context (supports both DB TripWorkspaceV04 and Demo TripWorkspace)
  const currentVersion =
    workspace.sharedState?.currentVersion ??
    (["confirmed", "traveling", "completed"].includes(workspace.trip.status)
      ? 1
      : 0);

  const blockingConflictIds =
    workspace.sharedState?.unresolvedBlockingConflictIds ??
    workspace.consensus.conflicts
      .filter(
        (c) => c.severity === "blocking" && c.resolutionStatus !== "resolved",
      )
      .map((c) => c.id);

  const planList = plans?.plans ?? [];
  const unreadNotifications = notifications.filter((n) => !n.readAt);
  const openQuickDecisions = (workspace.governance?.quickDecisions ?? []).filter(
    (d) => d.status === "open",
  );

  const pendingOwnSignals = workspace.signals.filter(
    (s) => s.memberId === member.memberId && s.status === "pending",
  );
  const pendingOwnConflicts = workspace.consensus.conflicts.filter(
    (c) =>
      c.memberIds.includes(member.memberId) &&
      c.resolutionStatus !== "resolved" &&
      !c.confirmedByMemberIds.includes(member.memberId),
  );
  const pendingOwnDecisions = openQuickDecisions.filter(
    (d) =>
      d.targetMemberIds.includes(member.memberId) &&
      !d.responses.some((r) => r.memberId === member.memberId),
  );

  const hasOwnSignalOrBudget =
    workspace.signals.some(
      (s) => s.memberId === member.memberId && s.status !== "rejected",
    ) ||
    member.budgetStatus !== "not_shared" ||
    (negotiation
      ? negotiation.own.budgetCents !== null ||
        negotiation.own.text.trim().length > 0
      : false);

  const hasVotedAnyPlan =
    planList.length > 0 &&
    planList.some((p) => Boolean(plans?.votesByPlanId?.[p.id]?.myVote));

  const hasRatedAllNegotiationPlans = negotiation
    ? negotiation.plans.length > 0 &&
      negotiation.plans.every(
        (p) => negotiation.own.ratings[p.id] !== undefined,
      )
    : false;

  const planVoteCount =
    planList.length > 0
      ? new Set(
          planList.flatMap((p) =>
            (plans?.votesByPlanId?.[p.id]?.votes ?? []).map((v) => v.memberId),
          ),
        ).size
      : 0;

  const stages = buildStages({
    pageType,
    hasSignalsOrPrefs:
      workspace.signals.length > 0 || hasOwnSignalOrBudget || planList.length > 0,
    hasLodgingOrPlans: Boolean(workspace.lodging) || planList.length > 0 || currentVersion > 0,
    hasPlans: planList.length > 0 || currentVersion > 0,
    currentVersion,
    hasUnreadUpdates: unreadNotifications.length > 0,
  });

  const tasks: GuideTask[] = [];
  let roleLabel = "参与者视图";
  let celebrationBanner: string | null = null;

  if (member.role === "organizer") {
    roleLabel = "组织者视图";
    const expected = workspace.trip.expectedMemberCount;
    const joined = workspace.members.length;
    const hasConflictsOrConfirm =
      blockingConflictIds.length > 0 ||
      pendingOwnSignals.length > 0 ||
      pendingOwnDecisions.length > 0;

    if (currentVersion === 0) {
      if (hasConflictsOrConfirm) {
        const conflictSpotlight =
          blockingConflictIds.length > 0
            ? "conflicts-panel"
            : pendingOwnSignals.length > 0
              ? "quick-confirm"
              : "quick-decisions";
        const reasonParts: string[] = [];
        if (blockingConflictIds.length > 0) {
          reasonParts.push(`${blockingConflictIds.length} 项阻塞冲突`);
        }
        if (pendingOwnSignals.length > 0) {
          reasonParts.push(`${pendingOwnSignals.length} 条待确认需求`);
        }
        if (pendingOwnDecisions.length > 0) {
          reasonParts.push(`${pendingOwnDecisions.length} 项待拍板提议`);
        }
        tasks.push({
          id: "org-conflicts",
          title: `处理${reasonParts.join("与")}`,
          detail: "先解开卡点，生成或定稿方案才不会来回返工。",
          done: false,
          priority: "high",
          actionLabel: "去处理",
          target: {
            href: `${root}/collaborate`,
            spotlight: conflictSpotlight,
          },
        });
      }

      if (planList.length === 0) {
        tasks.push({
          id: "org-generate-plans",
          title: "生成三套备选方案",
          detail: "一键对比省钱、平衡和宽松体验路线，不必等所有人全填完。",
          done: false,
          priority: "high",
          actionLabel: "去生成",
          target: {
            href: `${root}/plans`,
            spotlight: "generate-plans",
          },
        });
      } else {
        tasks.push({
          id: "org-publish-plan",
          title: "查看投票并发布第 1 版",
          detail: `当前已表态 ${planVoteCount}/${workspace.members.length} 人，确认后即可预览定稿。`,
          done: false,
          priority: "high",
          actionLabel: "去定稿",
          target: {
            href: `${root}/plans`,
            spotlight: "recommended-plan",
          },
        });
      }

      tasks.push({
        id: "org-members",
        title:
          joined < expected
            ? `邀请同伴加入（${joined}/${expected} 人）`
            : `同伴已齐（${joined}/${expected} 人）`,
        detail:
          joined < expected
            ? "把邀请链接丢群里；也可以先自己推进，同伴随时补加入。"
            : "大家都在团队里啦，可以安心推进方案。",
        done: joined >= expected,
        priority: "normal",
        actionLabel: joined < expected ? "去邀请" : "看成员",
        target: {
          href: `${root}/collaborate`,
          spotlight: "consensus-panel",
        },
      });

      tasks.push({
        id: "org-lodging",
        title: workspace.lodging ? "共同住宿锚点已设置" : "设置共同住宿或选景点",
        detail: workspace.lodging
          ? `已锚定「${workspace.lodging.name}」，路线会减少来回折返。`
          : "推荐项：设好酒店后每天从同一锚点出发更顺路。",
        done: Boolean(workspace.lodging),
        priority: "normal",
        actionLabel: workspace.lodging ? "去查看" : "去设置",
        target: {
          href: `${root}/collaborate`,
          spotlight: "lodging-panel",
        },
      });
    } else {
      if (unreadNotifications.length > 0) {
        tasks.push({
          id: "org-live-updates",
          title: `处理 ${unreadNotifications.length} 条行中提醒`,
          detail: "有新的变更或通知等待核对，确认后再发布新版本。",
          done: false,
          priority: "high",
          actionLabel: "去处理",
          target: {
            href: `${root}/live`,
            spotlight: "live-changes",
          },
        });
      }

      tasks.push({
        id: "org-post-publish",
        title: `查看第 ${currentVersion} 版正式行程`,
        detail: "核对交通凭证、天气提醒和 AA 共享账本，出发前发群确认。",
        done: pageType === "plan" && unreadNotifications.length === 0,
        priority: unreadNotifications.length > 0 ? "normal" : "low",
        actionLabel: "看行程单",
        target: {
          href: `${root}/plan`,
          spotlight: "final-itinerary",
        },
      });

      if (pendingOwnDecisions.length > 0 || blockingConflictIds.length > 0) {
        tasks.push({
          id: "org-conflicts",
          title: "还有待收尾的冲突或提议",
          detail: "回到共识板确认一下，确保大家信息同步。",
          done: false,
          priority: "normal",
          actionLabel: "去查看",
          target: {
            href: `${root}/collaborate`,
            spotlight:
              blockingConflictIds.length > 0
                ? "conflicts-panel"
                : "quick-decisions",
          },
        });
      }
    }
  } else {
    // Participant (member) flow — intentionally ultra-concise
    roleLabel = "参与者视图";

    tasks.push({
      id: "mem-preferences",
      title: hasOwnSignalOrBudget ? "已填写个人预算与偏好" : "填写个人预算与时间偏好",
      detail: hasOwnSignalOrBudget
        ? "需要微调的话随时可以在共识板或私密协商页修改。"
        : "具体金额仅自己可见，不会向同伴展示。",
      done: hasOwnSignalOrBudget,
      priority: hasOwnSignalOrBudget ? "normal" : "high",
      actionLabel: hasOwnSignalOrBudget ? "去修改" : "去填写",
      target:
        pageType === "negotiation"
          ? { href: `${root}/negotiation`, spotlight: "preferences" }
          : { href: `${root}/collaborate`, spotlight: "whisper-budget" },
    });

    const confirmCount =
      pendingOwnSignals.length +
      pendingOwnConflicts.length +
      pendingOwnDecisions.length;
    if (confirmCount > 0) {
      const confirmSpotlight =
        pendingOwnSignals.length > 0
          ? "quick-confirm"
          : pendingOwnConflicts.length > 0
            ? "conflicts-panel"
            : "quick-decisions";
      tasks.push({
        id: "mem-confirm",
        title: `确认 ${confirmCount} 项与你有关的事项`,
        detail: "涉及你的时间/预算或待拍板提议，一键接受或否决即可。",
        done: false,
        priority: "high",
        actionLabel: "去确认",
        target: {
          href: `${root}/collaborate`,
          spotlight: confirmSpotlight,
        },
      });
    }

    if (planList.length > 0 || currentVersion > 0) {
      const votedDone =
        hasVotedAnyPlan || hasRatedAllNegotiationPlans || currentVersion > 0;
      tasks.push({
        id: "mem-vote",
        title: votedDone ? "已完成候选方案表态" : "花 30 秒给候选方案表态",
        detail: votedDone
          ? "组织者会综合大家的投票与公平排序定稿。"
          : "点「可以接受」或去私密协商打分，避免选出你不喜欢的路线。",
        done: votedDone,
        priority: votedDone ? "normal" : "high",
        actionLabel: votedDone ? "看方案" : "去投票",
        target: {
          href: `${root}/plans`,
          spotlight: "recommended-plan",
        },
      });
    }

    if (currentVersion > 0 && unreadNotifications.length > 0) {
      tasks.push({
        id: "mem-live",
        title: `确认 ${unreadNotifications.length} 条行中变更通知`,
        detail: "行程有新动态，点开看一眼是否影响你的安排。",
        done: false,
        priority: "high",
        actionLabel: "去查看",
        target: {
          href: `${root}/live`,
          spotlight: "live-changes",
        },
      });
    } else if (currentVersion > 0) {
      tasks.push({
        id: "mem-view-final",
        title: "查看最终行程与 AA 账本",
        detail: "行程已经定稿，出发时间、地点和分摊明细都在里面。",
        done: pageType === "plan",
        priority: "low",
        actionLabel: "看行程单",
        target: {
          href: `${root}/plan`,
          spotlight: "final-itinerary",
        },
      });
    }
  }

  const trimmedTasks = tasks.slice(0, 4);
  const undoneTasks = trimmedTasks.filter((t) => !t.done);
  const highUndone = undoneTasks.filter((t) => t.priority === "high");
  const primaryTask = highUndone[0] ?? undoneTasks[0] ?? null;
  const allDoneForRole =
    undoneTasks.filter((t) => t.priority !== "low").length === 0;

  if (allDoneForRole) {
    celebrationBanner =
      member.role === "organizer"
        ? "行程已顺利定稿，目前没有卡点，祝大家周末玩得开心！"
        : "你的部分全部搞定啦！接下来交给组织者汇总，安心等出发吧~";
  }

  const mood: PetMood = muted
    ? "sleep"
    : allDoneForRole
      ? "celebrate"
      : highUndone.length > 0
        ? "todo"
        : "idle";

  const bubble = computeBubble({
    muted,
    tripId,
    pageType,
    highUndone,
  });

  return {
    visible: true,
    roleLabel,
    isTripContext: true,
    role: member.role === "organizer" ? "organizer" : "member",
    mood,
    pendingCount: undoneTasks.filter((t) => t.priority !== "low").length,
    allDoneForRole,
    celebrationBanner,
    pageTitle: meta.title,
    pageTip: meta.tip,
    stages,
    primaryTask,
    tasks: trimmedTasks,
    bubbleKey: bubble.bubbleKey,
    bubbleText: bubble.bubbleText,
    quickLinks: buildQuickLinks(root, pageType, member.role, currentVersion),
  };
}
