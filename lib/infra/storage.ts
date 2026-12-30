import { createHash, randomUUID } from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { logger } from "@/lib/infra/logger";

export const ALLOWED_UPLOAD_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

export type AllowedUploadMimeType = (typeof ALLOWED_UPLOAD_MIME_TYPES)[number];

export type AssetPurpose =
  | "extract_image"
  | "receipt"
  | "transport_evidence"
  | "place_photo"
  | "avatar";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10MB

export type StorageConfig = {
  provider: "aliyun_oss" | "tencent_cos" | "s3" | "minio";
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl?: string;
  forcePathStyle: boolean;
  retentionDays: number;
};

export function readStorageConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): StorageConfig | null {
  const bucket = env.STORAGE_BUCKET?.trim();
  const accessKeyId = env.STORAGE_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.STORAGE_SECRET_ACCESS_KEY?.trim();
  if (!bucket || !accessKeyId || !secretAccessKey) return null;

  const rawProvider = (env.STORAGE_PROVIDER ?? "aliyun_oss").trim().toLowerCase();
  const provider: StorageConfig["provider"] =
    rawProvider === "tencent_cos"
      ? "tencent_cos"
      : rawProvider === "minio"
        ? "minio"
        : rawProvider === "s3"
          ? "s3"
          : "aliyun_oss";

  const retentionRaw = Number(env.UPLOAD_RETENTION_DAYS ?? 7);
  const retentionDays =
    Number.isFinite(retentionRaw) && retentionRaw > 0
      ? Math.min(365, Math.round(retentionRaw))
      : 7;

  return {
    provider,
    endpoint: env.STORAGE_ENDPOINT?.trim() || undefined,
    region: env.STORAGE_REGION?.trim() || (provider === "aliyun_oss" ? "oss-cn-hangzhou" : "ap-shanghai"),
    bucket,
    accessKeyId,
    secretAccessKey,
    publicBaseUrl: env.STORAGE_PUBLIC_BASE_URL?.trim().replace(/\/+$/, "") || undefined,
    forcePathStyle: env.STORAGE_FORCE_PATH_STYLE === "true" || provider === "minio",
    retentionDays,
  };
}

export function isStorageConfigured(): boolean {
  return readStorageConfigFromEnv() !== null;
}

const globalStorage = globalThis as typeof globalThis & {
  __weekendS3Client?: { key: string; client: S3Client };
};

function getS3Client(config: StorageConfig): S3Client {
  const cacheKey = `${config.provider}|${config.endpoint ?? ""}|${config.region}|${config.bucket}|${config.accessKeyId}|${config.forcePathStyle}`;
  if (globalStorage.__weekendS3Client?.key === cacheKey) {
    return globalStorage.__weekendS3Client.client;
  }
  const client = new S3Client({
    region: config.region,
    ...(config.endpoint ? { endpoint: config.endpoint } : {}),
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
  globalStorage.__weekendS3Client = { key: cacheKey, client };
  return client;
}

function extensionForMime(mime: string): string {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "application/pdf":
      return "pdf";
    default:
      return "bin";
  }
}

export function buildObjectKey(params: {
  purpose: AssetPurpose;
  tripId?: string;
  mimeType: string;
}): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "/");
  const scope = params.tripId
    ? `trips/${params.tripId.replace(/[^a-zA-Z0-9_-]/g, "")}`
    : "shared";
  const ext = extensionForMime(params.mimeType);
  return `${params.purpose}/${scope}/${datePart}/${randomUUID()}.${ext}`;
}

export function validateUploadRequest(params: {
  mimeType: string;
  byteSize?: number;
}): { ok: true; mimeType: AllowedUploadMimeType } | { ok: false; message: string } {
  const mime = params.mimeType.trim().toLowerCase();
  if (!(ALLOWED_UPLOAD_MIME_TYPES as readonly string[]).includes(mime)) {
    return {
      ok: false,
      message: `不支持的文件类型：${mime}，仅允许 JPG/PNG/WebP/PDF`,
    };
  }
  if (typeof params.byteSize === "number" && params.byteSize > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      message: `文件超过上限（最大 ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)}MB）`,
    };
  }
  if (typeof params.byteSize === "number" && params.byteSize <= 0) {
    return {
      ok: false,
      message: "文件大小必须大于 0",
    };
  }
  return { ok: true, mimeType: mime as AllowedUploadMimeType };
}

export async function createPresignedUploadUrl(params: {
  purpose: AssetPurpose;
  mimeType: string;
  byteSize?: number;
  tripId?: string;
  uploadedByMemberId?: string;
  uploadedByUserId?: string;
  expiresInSeconds?: number;
}): Promise<{
  assetId: string;
  uploadUrl: string;
  objectKey: string;
  bucket: string;
  publicUrl: string | null;
  expiresInSeconds: number;
}> {
  const config = readStorageConfigFromEnv();
  if (!config) {
    throw new Error("对象存储未配置，请设置 STORAGE_BUCKET / STORAGE_ACCESS_KEY_ID / STORAGE_SECRET_ACCESS_KEY");
  }

  const check = validateUploadRequest({
    mimeType: params.mimeType,
    byteSize: params.byteSize,
  });
  if (!check.ok) {
    throw new Error(check.message);
  }

  const isPublic = params.purpose === "place_photo" || params.purpose === "avatar";
  const objectKey = buildObjectKey({
    purpose: params.purpose,
    tripId: params.tripId,
    mimeType: check.mimeType,
  });
  const expiresInSeconds = Math.max(60, Math.min(3600, params.expiresInSeconds ?? 600));
  const client = getS3Client(config);

  const command = new PutObjectCommand({
    Bucket: config.bucket,
    Key: objectKey,
    ContentType: check.mimeType,
    ...(params.byteSize ? { ContentLength: params.byteSize } : {}),
  });
  const uploadUrl = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });

  const retentionExpiresAt = isPublic
    ? null
    : new Date(Date.now() + config.retentionDays * 86_400_000);

  let assetId = `asset-${randomUUID()}`;
  if (isDatabaseMode()) {
    const created = await prisma.uploadedAsset.create({
      data: {
        tripId: params.tripId ?? null,
        uploadedByMemberId: params.uploadedByMemberId ?? null,
        uploadedByUserId: params.uploadedByUserId ?? null,
        bucket: config.bucket,
        objectKey,
        mimeType: check.mimeType,
        byteSize: params.byteSize ?? 0,
        purpose: params.purpose,
        isPublic,
        expiresAt: retentionExpiresAt,
      },
      select: { id: true },
    });
    assetId = created.id;
  }

  const publicUrl =
    isPublic && config.publicBaseUrl ? `${config.publicBaseUrl}/${objectKey}` : null;

  return {
    assetId,
    uploadUrl,
    objectKey,
    bucket: config.bucket,
    publicUrl,
    expiresInSeconds,
  };
}

export async function createPresignedReadUrl(params: {
  objectKey: string;
  expiresInSeconds?: number;
}): Promise<string> {
  const config = readStorageConfigFromEnv();
  if (!config) {
    throw new Error("对象存储未配置");
  }
  const client = getS3Client(config);
  const expiresIn = Math.max(60, Math.min(86_400, params.expiresInSeconds ?? 900));
  const command = new GetObjectCommand({
    Bucket: config.bucket,
    Key: params.objectKey,
  });
  return getSignedUrl(client, command, { expiresIn });
}

export async function uploadBufferToStorage(params: {
  buffer: Buffer;
  purpose: AssetPurpose;
  mimeType: string;
  tripId?: string;
  objectKey?: string;
  isPublic?: boolean;
}): Promise<{ objectKey: string; publicUrl: string | null; sha256: string }> {
  const config = readStorageConfigFromEnv();
  if (!config) {
    throw new Error("对象存储未配置");
  }
  const isPublic =
    params.isPublic ?? (params.purpose === "place_photo" || params.purpose === "avatar");
  const objectKey =
    params.objectKey ??
    buildObjectKey({
      purpose: params.purpose,
      tripId: params.tripId,
      mimeType: params.mimeType,
    });
  const sha256 = createHash("sha256").update(params.buffer).digest("hex");

  const client = getS3Client(config);
  await client.send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: objectKey,
      Body: params.buffer,
      ContentType: params.mimeType,
      CacheControl: isPublic ? "public, max-age=2592000" : "private, max-age=300",
    }),
  );

  if (isDatabaseMode()) {
    await prisma.uploadedAsset.upsert({
      where: { objectKey },
      create: {
        tripId: params.tripId ?? null,
        bucket: config.bucket,
        objectKey,
        mimeType: params.mimeType,
        byteSize: params.buffer.length,
        sha256,
        purpose: params.purpose,
        isPublic,
        expiresAt: isPublic
          ? null
          : new Date(Date.now() + config.retentionDays * 86_400_000),
      },
      update: {
        byteSize: params.buffer.length,
        sha256,
        deletedAt: null,
      },
    });
  }

  return {
    objectKey,
    publicUrl:
      isPublic && config.publicBaseUrl ? `${config.publicBaseUrl}/${objectKey}` : null,
    sha256,
  };
}

export async function readStorageObjectAsBuffer(objectKey: string): Promise<{
  buffer: Buffer;
  contentType: string;
}> {
  const config = readStorageConfigFromEnv();
  if (!config) {
    throw new Error("对象存储未配置");
  }
  const client = getS3Client(config);
  const res = await client.send(
    new GetObjectCommand({
      Bucket: config.bucket,
      Key: objectKey,
    }),
  );
  if (!res.Body) {
    throw new Error("对象内容为空");
  }
  const bytes = await res.Body.transformToByteArray();
  return {
    buffer: Buffer.from(bytes),
    contentType: res.ContentType ?? "application/octet-stream",
  };
}

export async function deleteStorageObject(objectKey: string): Promise<void> {
  const config = readStorageConfigFromEnv();
  if (!config) return;
  const client = getS3Client(config);
  await client.send(
    new DeleteObjectCommand({
      Bucket: config.bucket,
      Key: objectKey,
    }),
  );
}

export async function cleanupExpiredAssets(limit = 100): Promise<{
  deletedCount: number;
  failedCount: number;
}> {
  if (!isDatabaseMode() || !isStorageConfigured()) {
    return { deletedCount: 0, failedCount: 0 };
  }

  const now = new Date();
  const expired = await prisma.uploadedAsset.findMany({
    where: {
      deletedAt: null,
      expiresAt: { lte: now },
    },
    take: limit,
    select: { id: true, objectKey: true },
  });

  let deletedCount = 0;
  let failedCount = 0;
  for (const asset of expired) {
    try {
      await deleteStorageObject(asset.objectKey);
      await prisma.uploadedAsset.update({
        where: { id: asset.id },
        data: { deletedAt: now },
      });
      deletedCount += 1;
    } catch (err) {
      failedCount += 1;
      logger.warn({ err, objectKey: asset.objectKey }, "Failed to delete expired asset");
    }
  }

  return { deletedCount, failedCount };
}
