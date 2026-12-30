import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";

import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { logger } from "@/lib/infra/logger";
import { isRedisConfigured } from "@/lib/infra/redis";
import { recordQueueJobMetric } from "@/lib/infra/telemetry";

export const QUEUE_NAMES = [
  "ai-plan-generation",
  "ai-vision-extraction",
  "rag-reindex",
  "notifications-dispatch",
  "asset-cleanup",
] as const;

export type QueueName = (typeof QUEUE_NAMES)[number];

export type BackgroundJobView = {
  id: string;
  queueName: string;
  status: "queued" | "active" | "completed" | "failed";
  progress: number;
  result: unknown;
  errorMessage: string | null;
  tripId: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
};

type QueueHub = {
  queues: Map<QueueName, Queue>;
};

const globalQueue = globalThis as typeof globalThis & {
  __weekendBullQueues?: QueueHub;
};

function getQueueHub(): QueueHub {
  if (!globalQueue.__weekendBullQueues) {
    globalQueue.__weekendBullQueues = { queues: new Map() };
  }
  return globalQueue.__weekendBullQueues;
}

export function isQueueAvailable(): boolean {
  return isRedisConfigured();
}

export function buildBullMqConnectionOptions() {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 6379),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.pathname && parsed.pathname.length > 1
      ? { db: Number(parsed.pathname.slice(1)) || 0 }
      : {}),
    ...(parsed.protocol === "rediss:" ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}

export function getBullQueue(queueName: QueueName): Queue | null {
  const conn = buildBullMqConnectionOptions();
  if (!conn) return null;
  const hub = getQueueHub();
  let queue = hub.queues.get(queueName);
  if (!queue) {
    queue = new Queue(queueName, {
      connection: conn,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 1500,
        },
        removeOnComplete: { age: 86_400, count: 500 },
        removeOnFail: { age: 7 * 86_400, count: 500 },
      },
    });
    hub.queues.set(queueName, queue);
  }
  return queue;
}

export async function enqueueJob<T extends Record<string, unknown>>(params: {
  queueName: QueueName;
  name: string;
  data: T;
  tripId?: string;
  memberId?: string;
  userId?: string;
  idempotencyKey?: string;
}): Promise<{
  jobId: string;
  status: "queued" | "active" | "completed" | "failed";
  deduplicated: boolean;
}> {
  if (params.idempotencyKey && isDatabaseMode()) {
    const existing = await prisma.backgroundJob.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
      select: { id: true, status: true },
    });
    if (existing) {
      return {
        jobId: existing.id,
        status: existing.status as BackgroundJobView["status"],
        deduplicated: true,
      };
    }
  }

  const jobId = `job-${randomUUID()}`;
  if (isDatabaseMode()) {
    await prisma.backgroundJob.create({
      data: {
        id: jobId,
        queueName: params.queueName,
        tripId: params.tripId ?? null,
        memberId: params.memberId ?? null,
        userId: params.userId ?? null,
        idempotencyKey: params.idempotencyKey ?? null,
        status: "queued",
        progress: 0,
        inputJson: JSON.stringify(params.data),
      },
    });
  }

  const queue = getBullQueue(params.queueName);
  if (queue) {
    try {
      const bullJob = await queue.add(
        params.name,
        {
          backgroundJobId: jobId,
          ...params.data,
        },
        {
          jobId: params.idempotencyKey ? `idem-${params.idempotencyKey}` : jobId,
        },
      );
      if (isDatabaseMode() && bullJob.id) {
        await prisma.backgroundJob.update({
          where: { id: jobId },
          data: { bullJobId: String(bullJob.id) },
        });
      }
      recordQueueJobMetric(params.queueName, "queued");
    } catch (err) {
      logger.error({ err, jobId, queueName: params.queueName }, "Failed to enqueue BullMQ job");
      if (isDatabaseMode()) {
        await prisma.backgroundJob.update({
          where: { id: jobId },
          data: {
            status: "failed",
            errorMessage: err instanceof Error ? err.message : "队列投递失败",
          },
        });
      }
      throw err;
    }
  }

  return { jobId, status: "queued", deduplicated: false };
}

export async function getJobStatus(jobId: string): Promise<BackgroundJobView | null> {
  if (!isDatabaseMode()) return null;
  const row = await prisma.backgroundJob.findUnique({ where: { id: jobId } });
  if (!row) return null;
  let parsedResult: unknown = null;
  if (row.resultJson) {
    try {
      parsedResult = JSON.parse(row.resultJson);
    } catch {
      parsedResult = row.resultJson;
    }
  }
  return {
    id: row.id,
    queueName: row.queueName,
    status: row.status as BackgroundJobView["status"],
    progress: row.progress,
    result: parsedResult,
    errorMessage: row.errorMessage,
    tripId: row.tripId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}
