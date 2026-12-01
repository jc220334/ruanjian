import {
  MemberSchema,
  PlanVersionStoreSchema,
  WorkspaceSignalSchema,
  type Member,
  type PlanVersionStore,
  type WorkspaceSignal,
} from "../schemas";

/**
 * Persistence bridge between Role A's immutable domain contracts (`PlanVersionStore`,
 * `WorkspaceSignal[]`, `Member`) and Role B's Prisma SQLite records
 * (note: `prisma/schema.prisma` stores `Member.maxBudget Int?`, mapped cleanly to `maxBudgetCents`).
 */
export type PrismaMemberRowLike = {
  id: string;
  name: string;
  role: string;
  maxBudget: number | null;
};

export function mapPrismaMemberToDomainMember(
  row: PrismaMemberRowLike,
): Member {
  return MemberSchema.parse({
    id: row.id,
    name: row.name,
    role: row.role,
    maxBudgetCents: row.maxBudget,
  });
}

export function mapDomainMemberToPrismaFields(member: Member): {
  id: string;
  name: string;
  role: Member["role"];
  maxBudget: number | null;
} {
  return {
    id: member.id,
    name: member.name,
    role: member.role,
    maxBudget: member.maxBudgetCents,
  };
}

export function serializePlanVersionStore(store: PlanVersionStore): string {
  const validated = PlanVersionStoreSchema.parse(store);
  return JSON.stringify(validated);
}

export function deserializePlanVersionStore(rawJson: string): PlanVersionStore {
  const parsed: unknown = JSON.parse(rawJson);
  return PlanVersionStoreSchema.parse(parsed);
}

export function serializeWorkspaceSignals(signals: WorkspaceSignal[]): string {
  const validated = signals.map((s) => WorkspaceSignalSchema.parse(s));
  return JSON.stringify(validated);
}

export function deserializeWorkspaceSignals(rawJson: string): WorkspaceSignal[] {
  const parsed: unknown = JSON.parse(rawJson);
  return WorkspaceSignalSchema.array().parse(parsed);
}
