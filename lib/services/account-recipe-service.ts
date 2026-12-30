import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";

import { redactSensitivePii } from "@/ai/rules/signal-extraction";
import { createOpaqueToken, hashOpaqueToken } from "@/lib/auth/token";
import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import {
  createTripInDatabase,
  isDatabaseMode,
  parseWorkspaceJson,
} from "@/lib/db-services/trip-service";
import { MockServiceError } from "@/lib/mock-services/errors";
import { findRainFallbacks } from "@/lib/rag";
import type { FinalTripPlan, MemberSignal } from "@/types/trip";

export const ACCOUNT_SESSION_COOKIE = "wt_account_session";
const LONG_TTL_MS = 365 * 24 * 60 * 60 * 1000;

export const StandingPreferencesSchema = z.object({
  defaultOrigin: z.string().trim().max(40).optional(),
  dietaryLimits: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
  pacePreference: z.enum(["relaxed", "balanced", "compact"]).default("balanced"),
  budgetBand: z.enum(["budget", "moderate", "comfort"]).default("moderate"),
});

export type StandingPreferences = z.infer<typeof StandingPreferencesSchema>;

export type ClaimedAccountRecord = {
  accountId: string;
  displayName: string;
  contactHash: string;
  maskedContact: string;
  claimedTripIds: string[];
  standingPreferences: StandingPreferences;
  mcpTokenIds: string[];
  createdAt: string;
  updatedAt: string;
};

export type PersonalMcpTokenRecord = {
  tokenId: string;
  tokenHash: string;
  accountId: string;
  label: string;
  scopes: string[];
  allowedTripIds: string[];
  createdAt: string;
  revokedAt: string | null;
};

export type TripRecipeRecord = {
  recipeId: string;
  sourceTripId: string;
  title: string;
  destination: string;
  durationDays: number;
  estimatedPerPersonRangeCents: { min: number; max: number };
  validatedStops: Array<{ title: string; location: string }>;
  rainIndoorFallbacks: string[];
  pitfallNotes: string[];
  forkCount: number;
  createdAt: string;
};

// In-memory fallback strictly for mock mode
const globalAccountState = globalThis as typeof globalThis & {
  __weekendAccountKv?: Map<string, string>;
};

function getMemKv(): Map<string, string> {
  if (!globalAccountState.__weekendAccountKv) {
    globalAccountState.__weekendAccountKv = new Map();
  }
  return globalAccountState.__weekendAccountKv;
}

function maskContact(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes("@")) {
    const [local = "", domain = ""] = trimmed.split("@");
    return `${local.slice(0, 2)}***@${domain}`;
  }
  if (/^\d{7,15}$/.test(trimmed)) {
    return `${trimmed.slice(0, 3)}****${trimmed.slice(-4)}`;
  }
  return `${trimmed.slice(0, 2)}***`;
}

function readAccountCookieFromHeader(request: Request): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === ACCOUNT_SESSION_COOKIE) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function buildAccountSessionCookie(token: string): string {
  const secure = process.env.SESSION_COOKIE_SECURE === "true" ? "; Secure" : "";
  return `${ACCOUNT_SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(LONG_TTL_MS / 1000)}${secure}`;
}

function toPublicAccountView(account: ClaimedAccountRecord) {
  return {
    accountId: account.accountId,
    displayName: account.displayName,
    maskedContact: account.maskedContact,
    claimedTripIds: account.claimedTripIds,
    standingPreferences: account.standingPreferences,
    mcpTokenCount: account.mcpTokenIds.length,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function dbUserToClaimedRecord(userId: string): Promise<ClaimedAccountRecord | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      identities: { select: { provider: true, providerAccountId: true }, take: 1 },
      memberships: { select: { tripId: true } },
      mcpTokens: { where: { revokedAt: null }, select: { id: true } },
    },
  });
  if (!user) return null;
  const contactHash =
    user.identities[0]?.providerAccountId ??
    hashOpaqueToken(`account-contact:${user.id}`);
  return {
    accountId: user.id,
    displayName: user.displayName,
    contactHash,
    maskedContact: user.maskedContact ?? "已绑定账号",
    claimedTripIds: Array.from(new Set(user.memberships.map((m) => m.tripId))),
    standingPreferences: StandingPreferencesSchema.parse(
      parseJsonSafe(user.standingPreferencesJson, {}),
    ),
    mcpTokenIds: user.mcpTokens.map((t) => t.id),
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export async function claimGuestAccount(params: {
  request: Request;
  tripId: string;
  contact: string;
  displayName?: string;
  standingPreferences?: Partial<StandingPreferences>;
}) {
  const context = await getActiveMemberContext(params.request, params.tripId);
  const normalizedContact = params.contact.trim().toLowerCase();
  const contactHash = hashOpaqueToken(`account-contact:${normalizedContact}`);
  const masked = maskContact(normalizedContact);
  const nowIso = new Date().toISOString();
  const provider = normalizedContact.includes("@") ? "email" : "phone";

  if (isDatabaseMode()) {
    const existingIdentity = await prisma.userIdentity.findUnique({
      where: {
        provider_providerAccountId: {
          provider,
          providerAccountId: contactHash,
        },
      },
      include: { user: true },
    });

    let userId: string;
    if (existingIdentity) {
      userId = existingIdentity.userId;
      const mergedPrefs = params.standingPreferences
        ? StandingPreferencesSchema.parse({
            ...parseJsonSafe(existingIdentity.user.standingPreferencesJson, {}),
            ...params.standingPreferences,
          })
        : undefined;
      await prisma.user.update({
        where: { id: userId },
        data: {
          ...(params.displayName?.trim()
            ? { displayName: params.displayName.trim() }
            : {}),
          ...(mergedPrefs
            ? { standingPreferencesJson: JSON.stringify(mergedPrefs) }
            : {}),
        },
      });
    } else {
      const createdUser = await prisma.user.create({
        data: {
          displayName: params.displayName?.trim() || context.member.name,
          maskedContact: masked,
          standingPreferencesJson: JSON.stringify(
            StandingPreferencesSchema.parse(params.standingPreferences ?? {}),
          ),
          identities: {
            create: {
              provider,
              providerAccountId: contactHash,
              verifiedAt: null,
            },
          },
        },
        select: { id: true },
      });
      userId = createdUser.id;
    }

    await prisma.member.update({
      where: { id: context.member.id },
      data: { userId },
    });

    const sessionToken = createOpaqueToken();
    await prisma.accountSession.create({
      data: {
        userId,
        tokenHash: hashOpaqueToken(sessionToken),
        expiresAt: new Date(Date.now() + LONG_TTL_MS),
      },
    });

    const record = await dbUserToClaimedRecord(userId);
    if (!record) {
      throw new MockServiceError(500, "INTERNAL_ERROR", "账号创建失败");
    }

    return {
      account: toPublicAccountView(record),
      sessionToken,
      cookieHeader: buildAccountSessionCookie(sessionToken),
    };
  }

  const lookupKey = `claimed_account_idx:${contactHash}`;
  const kv = getMemKv();
  const existingAccountId = kv.get(lookupKey) ?? null;

  let account: ClaimedAccountRecord | null = null;
  if (existingAccountId) {
    const raw = kv.get(`claimed_account:${existingAccountId}`);
    if (raw) account = JSON.parse(raw) as ClaimedAccountRecord;
  }

  if (!account) {
    const accountId = `acct-${randomUUID()}`;
    account = {
      accountId,
      displayName: params.displayName?.trim() || context.member.name,
      contactHash,
      maskedContact: masked,
      claimedTripIds: [params.tripId],
      standingPreferences: StandingPreferencesSchema.parse(
        params.standingPreferences ?? {},
      ),
      mcpTokenIds: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    kv.set(lookupKey, accountId);
  } else {
    account.claimedTripIds = Array.from(
      new Set([...account.claimedTripIds, params.tripId]),
    );
    if (params.displayName?.trim()) {
      account.displayName = params.displayName.trim();
    }
    if (params.standingPreferences) {
      account.standingPreferences = StandingPreferencesSchema.parse({
        ...account.standingPreferences,
        ...params.standingPreferences,
      });
    }
    account.updatedAt = nowIso;
  }

  kv.set(`claimed_account:${account.accountId}`, JSON.stringify(account));
  const sessionToken = createOpaqueToken();
  kv.set(
    `account_session:${hashOpaqueToken(sessionToken)}`,
    JSON.stringify({ accountId: account.accountId, createdAt: nowIso }),
  );

  return {
    account: toPublicAccountView(account),
    sessionToken,
    cookieHeader: buildAccountSessionCookie(sessionToken),
  };
}

export async function resolveClaimedAccount(
  request: Request,
): Promise<ClaimedAccountRecord | null> {
  let token = readAccountCookieFromHeader(request);
  if (!token) {
    try {
      const store = await cookies();
      token = store.get(ACCOUNT_SESSION_COOKIE)?.value ?? null;
    } catch {
      token = null;
    }
  }
  if (!token) return null;

  const tokenHash = hashOpaqueToken(token);
  if (isDatabaseMode()) {
    const session = await prisma.accountSession.findUnique({
      where: { tokenHash },
      select: { userId: true, revokedAt: true, expiresAt: true },
    });
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      return null;
    }
    return dbUserToClaimedRecord(session.userId);
  }

  const kv = getMemKv();
  const sessionRaw = kv.get(`account_session:${tokenHash}`);
  if (!sessionRaw) return null;
  const session = JSON.parse(sessionRaw) as { accountId: string };
  const accountRaw = kv.get(`claimed_account:${session.accountId}`);
  if (!accountRaw) return null;
  return JSON.parse(accountRaw) as ClaimedAccountRecord;
}

export async function getClaimedAccountView(request: Request) {
  const account = await resolveClaimedAccount(request);
  if (!account) {
    throw new MockServiceError(401, "SESSION_INVALID", "尚未认领轻量账号");
  }
  return toPublicAccountView(account);
}

export async function updateClaimedAccountPreferences(
  request: Request,
  input: unknown,
) {
  const account = await resolveClaimedAccount(request);
  if (!account) {
    throw new MockServiceError(401, "SESSION_INVALID", "尚未认领轻量账号");
  }
  const prefs = StandingPreferencesSchema.parse(input);
  if (isDatabaseMode()) {
    await prisma.user.update({
      where: { id: account.accountId },
      data: { standingPreferencesJson: JSON.stringify(prefs) },
    });
    const updated = await dbUserToClaimedRecord(account.accountId);
    if (!updated) {
      throw new MockServiceError(404, "SESSION_INVALID", "账号不存在");
    }
    return toPublicAccountView(updated);
  }

  account.standingPreferences = prefs;
  account.updatedAt = new Date().toISOString();
  getMemKv().set(`claimed_account:${account.accountId}`, JSON.stringify(account));
  return toPublicAccountView(account);
}

export async function clearClaimedAccountMemory(request: Request) {
  const account = await resolveClaimedAccount(request);
  if (!account) {
    throw new MockServiceError(401, "SESSION_INVALID", "尚未认领轻量账号");
  }
  const emptyPrefs = StandingPreferencesSchema.parse({});
  if (isDatabaseMode()) {
    await prisma.user.update({
      where: { id: account.accountId },
      data: { standingPreferencesJson: JSON.stringify(emptyPrefs) },
    });
    const updated = await dbUserToClaimedRecord(account.accountId);
    if (!updated) {
      throw new MockServiceError(404, "SESSION_INVALID", "账号不存在");
    }
    return toPublicAccountView(updated);
  }

  account.standingPreferences = emptyPrefs;
  account.updatedAt = new Date().toISOString();
  getMemKv().set(`claimed_account:${account.accountId}`, JSON.stringify(account));
  return toPublicAccountView(account);
}

export async function issuePersonalMcpToken(params: {
  request: Request;
  label?: string;
}) {
  const account = await resolveClaimedAccount(params.request);
  if (!account) {
    throw new MockServiceError(
      401,
      "SESSION_INVALID",
      "仅已完成账号登录或认领的成员可签发个人 MCP 授权令牌",
    );
  }
  const rawToken = `wtmcp_${createOpaqueToken()}`;
  const tokenHash = hashOpaqueToken(rawToken);
  const label = params.label?.trim() || "个人 AI 助理只读令牌";
  const scopes = ["trip:read", "conflicts:read", "inspiration:submit"];
  const allowedTripIds = [...account.claimedTripIds];
  const createdAtIso = new Date().toISOString();

  if (isDatabaseMode()) {
    const created = await prisma.personalMcpToken.create({
      data: {
        accountId: account.accountId,
        tokenHash,
        label,
        scopesJson: JSON.stringify(scopes),
        allowedTripIdsJson: JSON.stringify(allowedTripIds),
      },
    });
    return {
      tokenId: created.id,
      token: rawToken,
      label: created.label,
      scopes,
      allowedTripIds,
      createdAt: created.createdAt.toISOString(),
    };
  }

  const tokenId = `mcpt-${randomUUID()}`;
  const record: PersonalMcpTokenRecord = {
    tokenId,
    tokenHash,
    accountId: account.accountId,
    label,
    scopes,
    allowedTripIds,
    createdAt: createdAtIso,
    revokedAt: null,
  };
  const kv = getMemKv();
  kv.set(`mcp_token:${tokenHash}`, JSON.stringify(record));
  account.mcpTokenIds = Array.from(new Set([...account.mcpTokenIds, tokenId]));
  account.updatedAt = createdAtIso;
  kv.set(`claimed_account:${account.accountId}`, JSON.stringify(account));

  return {
    tokenId,
    token: rawToken,
    label: record.label,
    scopes: record.scopes,
    allowedTripIds: record.allowedTripIds,
    createdAt: record.createdAt,
  };
}

export async function verifyPersonalMcpToken(
  rawToken: string,
): Promise<PersonalMcpTokenRecord | null> {
  if (!rawToken || !rawToken.startsWith("wtmcp_")) {
    return null;
  }
  const tokenHash = hashOpaqueToken(rawToken);
  if (isDatabaseMode()) {
    const row = await prisma.personalMcpToken.findUnique({ where: { tokenHash } });
    if (!row || row.revokedAt) return null;
    return {
      tokenId: row.id,
      tokenHash: row.tokenHash,
      accountId: row.accountId,
      label: row.label,
      scopes: parseJsonSafe<string[]>(row.scopesJson, []),
      allowedTripIds: parseJsonSafe<string[]>(row.allowedTripIdsJson, []),
      createdAt: row.createdAt.toISOString(),
      revokedAt: null,
    };
  }

  const raw = getMemKv().get(`mcp_token:${tokenHash}`);
  if (!raw) return null;
  const record = JSON.parse(raw) as PersonalMcpTokenRecord;
  if (record.revokedAt) return null;
  return record;
}

export async function revokePersonalMcpTokens(
  request: Request,
  tokenId?: string,
) {
  const account = await resolveClaimedAccount(request);
  if (!account) {
    throw new MockServiceError(401, "SESSION_INVALID", "尚未认领轻量账号");
  }
  if (isDatabaseMode()) {
    const res = await prisma.personalMcpToken.updateMany({
      where: {
        accountId: account.accountId,
        revokedAt: null,
        ...(tokenId ? { id: tokenId } : {}),
      },
      data: { revokedAt: new Date() },
    });
    return { revokedCount: res.count };
  }

  const kv = getMemKv();
  let revokedCount = 0;
  for (const [k, raw] of kv.entries()) {
    if (!k.startsWith("mcp_token:")) continue;
    const rec = JSON.parse(raw) as PersonalMcpTokenRecord;
    if (rec.accountId !== account.accountId) continue;
    if (tokenId && rec.tokenId !== tokenId) continue;
    rec.revokedAt = new Date().toISOString();
    kv.set(k, JSON.stringify(rec));
    revokedCount += 1;
  }
  account.mcpTokenIds = tokenId
    ? account.mcpTokenIds.filter((id) => id !== tokenId)
    : [];
  account.updatedAt = new Date().toISOString();
  kv.set(`claimed_account:${account.accountId}`, JSON.stringify(account));
  return { revokedCount };
}

function rowToTripRecipe(row: {
  id: string;
  sourceTripId: string;
  title: string;
  destination: string;
  durationDays: number;
  minPerPersonCents: number;
  maxPerPersonCents: number;
  payloadJson: string;
  forkCount: number;
  createdAt: Date;
}): TripRecipeRecord {
  const payload = parseJsonSafe<{
    validatedStops?: Array<{ title: string; location: string }>;
    rainIndoorFallbacks?: string[];
    pitfallNotes?: string[];
  }>(row.payloadJson, {});
  return {
    recipeId: row.id,
    sourceTripId: row.sourceTripId,
    title: row.title,
    destination: row.destination,
    durationDays: row.durationDays,
    estimatedPerPersonRangeCents: {
      min: row.minPerPersonCents,
      max: row.maxPerPersonCents,
    },
    validatedStops: payload.validatedStops ?? [],
    rainIndoorFallbacks: payload.rainIndoorFallbacks ?? [],
    pitfallNotes: payload.pitfallNotes ?? [],
    forkCount: row.forkCount,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function archiveTripAsRecipe(params: {
  request: Request;
  tripId: string;
  title?: string;
  pitfallNotes?: string[];
}): Promise<TripRecipeRecord> {
  const context = await getActiveMemberContext(params.request, params.tripId);
  const trip = await prisma.trip.findUniqueOrThrow({
    where: { id: params.tripId },
    include: {
      members: { select: { id: true } },
      versions: {
        orderBy: { version: "desc" },
        take: 1,
      },
    },
  });

  const destination =
    trip.destination?.trim() ||
    trip.destinationPreference?.trim() ||
    "精选目的地";
  const durationDays = Math.max(
    1,
    Math.ceil(
      (trip.endAt.getTime() - trip.startAt.getTime()) / (24 * 60 * 60 * 1000),
    ),
  );

  let validatedStops: Array<{ title: string; location: string }> = [];
  let perPerson = 0;

  const latestVersion = trip.versions[0];
  if (latestVersion) {
    const snap = JSON.parse(latestVersion.snapshotJson) as FinalTripPlan;
    validatedStops = snap.sharedSegments.map((seg) => ({
      title: redactSensitivePii(seg.title).sanitizedText,
      location: redactSensitivePii(seg.location).sanitizedText,
    }));
    const count = Math.max(1, trip.members.length);
    perPerson = Math.round(snap.totals.teamTotalCents / count);
  }

  const rainResult = findRainFallbacks({ city: destination, topK: 3 });
  const rainIndoorFallbacks = rainResult.hits.map((hit) => hit.document.title);
  const sanitizedPitfalls = (params.pitfallNotes ?? [])
    .map((n) => redactSensitivePii(n.trim()).sanitizedText)
    .filter(Boolean);

  const title = redactSensitivePii(
    params.title?.trim() || `${destination} · ${durationDays}日活行程配方`,
  ).sanitizedText;
  const minPerPersonCents = Math.round(perPerson * 0.9);
  const maxPerPersonCents = Math.round(perPerson * 1.15);

  if (isDatabaseMode()) {
    const created = await prisma.tripRecipe.create({
      data: {
        sourceTripId: context.trip.id,
        authorUserId: context.member.userId ?? null,
        title,
        destination,
        durationDays,
        minPerPersonCents,
        maxPerPersonCents,
        payloadJson: JSON.stringify({
          validatedStops,
          rainIndoorFallbacks,
          pitfallNotes: sanitizedPitfalls,
        }),
      },
    });
    return rowToTripRecipe(created);
  }

  const recipeId = `recipe-${randomUUID()}`;
  const recipe: TripRecipeRecord = {
    recipeId,
    sourceTripId: context.trip.id,
    title,
    destination,
    durationDays,
    estimatedPerPersonRangeCents: {
      min: minPerPersonCents,
      max: maxPerPersonCents,
    },
    validatedStops,
    rainIndoorFallbacks,
    pitfallNotes: sanitizedPitfalls,
    forkCount: 0,
    createdAt: new Date().toISOString(),
  };
  getMemKv().set(`trip_recipe:${recipeId}`, JSON.stringify(recipe));
  return recipe;
}

export async function listTripRecipes(): Promise<TripRecipeRecord[]> {
  if (isDatabaseMode()) {
    const rows = await prisma.tripRecipe.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return rows.map(rowToTripRecipe);
  }

  const out: TripRecipeRecord[] = [];
  for (const [k, raw] of getMemKv().entries()) {
    if (k.startsWith("trip_recipe:")) {
      out.push(JSON.parse(raw) as TripRecipeRecord);
    }
  }
  return out;
}

export async function forkTripRecipe(params: {
  recipeId: string;
  origin: string;
  startAt: string;
  endAt: string;
  expectedMemberCount: number;
  organizerName: string;
  organizerMaxBudgetCents?: number;
}) {
  let recipe: TripRecipeRecord | null = null;
  if (isDatabaseMode()) {
    const row = await prisma.tripRecipe.findUnique({
      where: { id: params.recipeId },
    });
    recipe = row ? rowToTripRecipe(row) : null;
  } else {
    const raw = getMemKv().get(`trip_recipe:${params.recipeId}`);
    recipe = raw ? (JSON.parse(raw) as TripRecipeRecord) : null;
  }

  if (!recipe) {
    throw new MockServiceError(404, "RECIPE_NOT_FOUND", "找不到该行程配方");
  }

  const created = await createTripInDatabase({
    title: `${recipe.destination}共创（源自配方）`,
    origin: params.origin,
    destinationPreference: recipe.destination,
    expectedMemberCount: params.expectedMemberCount,
    startAt: params.startAt,
    endAt: params.endAt,
    organizer: {
      name: params.organizerName,
      maxBudgetCents: params.organizerMaxBudgetCents,
    },
    sharedPreferences: [],
    initialConstraints: [],
    mustTravelTogether: false,
  });

  const trip = await prisma.trip.findUniqueOrThrow({
    where: { id: created.tripId },
  });
  const stored = parseWorkspaceJson(trip.workspaceJson);
  const nowIso = new Date().toISOString();
  const inspirationSignals: MemberSignal[] = recipe.validatedStops
    .slice(0, 8)
    .map((stop, idx) => ({
      id: `recipe-sig-${idx + 1}`,
      memberId: null,
      kind: "inspiration",
      polarity: "positive",
      hardness: "soft",
      status: "pending",
      confidence: 0.9,
      content: `${stop.title}（${stop.location}）`,
      source: {
        type: "form",
        label: `活行程配方：${recipe.title}`,
      },
      updatedAt: nowIso,
    }));

  await prisma.trip.update({
    where: { id: created.tripId },
    data: {
      version: { increment: 1 },
      workspaceJson: JSON.stringify({
        ...stored,
        signals: [...stored.signals, ...inspirationSignals],
      }),
    },
  });

  if (isDatabaseMode()) {
    await prisma.tripRecipe.update({
      where: { id: recipe.recipeId },
      data: { forkCount: { increment: 1 } },
    });
    recipe.forkCount += 1;
  } else {
    recipe.forkCount += 1;
    getMemKv().set(`trip_recipe:${recipe.recipeId}`, JSON.stringify(recipe));
  }

  return {
    recipe,
    trip: created,
  };
}
