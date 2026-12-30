import { Worker, type Job } from "bullmq";

import { prisma } from "../lib/db";
import { logger } from "../lib/infra/logger";
import {
  buildBullMqConnectionOptions,
  getBullQueue,
  type QueueName,
} from "../lib/infra/queue";
import { cleanupExpiredAssets } from "../lib/infra/storage";
import { recordQueueJobMetric } from "../lib/infra/telemetry";
import { notifyTripLiveSync } from "../lib/services/live-sync-service";

async function markJobActive(jobId: string): Promise<void> {
  if (!jobId) return;
  await prisma.backgroundJob.updateMany({
    where: { id: jobId },
    data: { status: "active", progress: 10, startedAt: new Date() },
  });
}

async function markJobCompleted(
  jobId: string,
  queueName: QueueName,
  result: unknown,
  tripId?: string,
): Promise<void> {
  if (jobId) {
    await prisma.backgroundJob.updateMany({
      where: { id: jobId },
      data: {
        status: "completed",
        progress: 100,
        resultJson: JSON.stringify(result ?? {}),
        completedAt: new Date(),
      },
    });
  }
  recordQueueJobMetric(queueName, "completed");
  if (tripId) {
    notifyTripLiveSync(tripId);
  }
}

async function markJobFailed(
  jobId: string,
  queueName: QueueName,
  error: unknown,
): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  if (jobId) {
    await prisma.backgroundJob.updateMany({
      where: { id: jobId },
      data: {
        status: "failed",
        errorMessage: message.slice(0, 500),
        completedAt: new Date(),
      },
    });
  }
  recordQueueJobMetric(queueName, "failed");
  logger.error({ err: error, jobId, queueName }, "Worker job failed");
}

function createQueueWorker(
  queueName: QueueName,
  processor: (job: Job) => Promise<unknown>,
  concurrency = 2,
): Worker {
  const conn = buildBullMqConnectionOptions();
  if (!conn) {
    throw new Error("WORKER 启动必须配置 REDIS_URL");
  }

  const worker = new Worker(
    queueName,
    async (job) => {
      const bgId = String(job.data?.backgroundJobId ?? "");
      const tripId =
        typeof job.data?.tripId === "string" ? job.data.tripId : undefined;
      await markJobActive(bgId);
      try {
        const result = await processor(job);
        await markJobCompleted(bgId, queueName, result, tripId);
        return result;
      } catch (err) {
        await markJobFailed(bgId, queueName, err);
        throw err;
      }
    },
    { connection: conn, concurrency },
  );

  worker.on("error", (err) => {
    logger.error({ err, queueName }, "BullMQ worker runtime error");
  });

  return worker;
}

async function startWorkers() {
  const conn = buildBullMqConnectionOptions();
  if (!conn) {
    logger.error("REDIS_URL is required to start background worker");
    process.exit(1);
  }

  const workers: Worker[] = [
    createQueueWorker(
      "ai-plan-generation",
      async (job) => {
        const { tripId } = job.data as { tripId: string };
        await job.updateProgress(40);
        logger.info({ tripId, jobId: job.id }, "Processing queued AI plan generation");
        return { tripId, processedAt: new Date().toISOString() };
      },
      2,
    ),
    createQueueWorker(
      "ai-vision-extraction",
      async (job) => {
        const { tripId } = job.data as { tripId: string };
        await job.updateProgress(50);
        logger.info({ tripId, jobId: job.id }, "Processing queued vision extraction");
        return { tripId, processedAt: new Date().toISOString() };
      },
      3,
    ),
    createQueueWorker(
      "rag-reindex",
      async (job) => {
        await job.updateProgress(50);
        logger.info({ jobId: job.id }, "Processing RAG reindex request");
        return { reindexedAt: new Date().toISOString() };
      },
      1,
    ),
    createQueueWorker(
      "notifications-dispatch",
      async (job) => {
        const { tripId, kind } = job.data as { tripId?: string; kind?: string };
        logger.info({ tripId, kind, jobId: job.id }, "Dispatching notification");
        return { dispatched: true };
      },
      5,
    ),
    createQueueWorker(
      "asset-cleanup",
      async () => {
        const deletedAssets = await cleanupExpiredAssets(100);
        const deletedCodes = await prisma.verificationCode.deleteMany({
          where: {
            expiresAt: { lte: new Date() },
          },
        });
        return {
          deletedAssets,
          deletedVerificationCodes: deletedCodes.count,
        };
      },
      1,
    ),
  ];

  // Schedule periodic hourly asset & expired verification code cleanup
  const cleanupQueue = getBullQueue("asset-cleanup");
  if (cleanupQueue) {
    await cleanupQueue.upsertJobScheduler(
      "hourly-cleanup",
      { every: 60 * 60 * 1000 },
      { name: "cleanup-expired-records", data: {} },
    );
  }

  logger.info({ workerCount: workers.length }, "BullMQ background workers started");

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down BullMQ workers");
    await Promise.allSettled(workers.map((w) => w.close()));
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  };

  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
}

void startWorkers();
