export type ImageMetadataStripResult = {
  sanitizedDataUrl: string;
  exifStripped: boolean;
  byteSize: number;
  format: "jpeg" | "png" | "webp" | "unknown";
};

function parseDataUrl(dataUrl: string): {
  mime: string;
  buffer: Buffer;
} | null {
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1]!.toLowerCase();
  const buffer = Buffer.from(match[2]!, "base64");
  return { mime, buffer };
}

function stripJpegMetadata(buf: Buffer): { buffer: Buffer; stripped: boolean } {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return { buffer: buf, stripped: false };
  }
  const parts: Buffer[] = [buf.subarray(0, 2)];
  let offset = 2;
  let stripped = false;

  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1]!;
    if (marker === 0xda || marker === 0xd9) {
      parts.push(buf.subarray(offset));
      return { buffer: Buffer.concat(parts), stripped };
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(buf.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }
    const len = buf.readUInt16BE(offset + 2);
    if (len < 2 || offset + 2 + len > buf.length) break;
    const isMetadataSegment = marker === 0xe1 || marker === 0xfe; // APP1 (EXIF/XMP/GPS) or COM
    if (isMetadataSegment) {
      stripped = true;
    } else {
      parts.push(buf.subarray(offset, offset + 2 + len));
    }
    offset += 2 + len;
  }

  parts.push(buf.subarray(offset));
  return { buffer: Buffer.concat(parts), stripped };
}

function stripPngMetadata(buf: Buffer): { buffer: Buffer; stripped: boolean } {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(signature)) {
    return { buffer: buf, stripped: false };
  }
  const metaChunks = new Set(["tEXt", "zTXt", "iTXt", "eXIf"]);
  const parts: Buffer[] = [buf.subarray(0, 8)];
  let offset = 8;
  let stripped = false;

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > buf.length) break;
    const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
    if (metaChunks.has(type)) {
      stripped = true;
    } else {
      parts.push(buf.subarray(offset, chunkEnd));
    }
    offset = chunkEnd;
    if (type === "IEND") break;
  }

  return { buffer: Buffer.concat(parts), stripped };
}

/**
 * Strips EXIF/XMP/GPS/text metadata chunks from JPEG/PNG data URLs in pure memory
 * before sending screenshots to external multimodal vision APIs.
 */
export function stripImageMetadata(dataUrl: string): ImageMetadataStripResult {
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) {
    return {
      sanitizedDataUrl: dataUrl,
      exifStripped: false,
      byteSize: dataUrl.length,
      format: "unknown",
    };
  }

  if (parsed.mime.includes("jpeg") || parsed.mime.includes("jpg")) {
    const result = stripJpegMetadata(parsed.buffer);
    return {
      sanitizedDataUrl: `data:${parsed.mime};base64,${result.buffer.toString("base64")}`,
      exifStripped: result.stripped,
      byteSize: result.buffer.length,
      format: "jpeg",
    };
  }

  if (parsed.mime.includes("png")) {
    const result = stripPngMetadata(parsed.buffer);
    return {
      sanitizedDataUrl: `data:${parsed.mime};base64,${result.buffer.toString("base64")}`,
      exifStripped: result.stripped,
      byteSize: result.buffer.length,
      format: "png",
    };
  }

  if (parsed.mime.includes("webp")) {
    return {
      sanitizedDataUrl: dataUrl,
      exifStripped: false,
      byteSize: parsed.buffer.length,
      format: "webp",
    };
  }

  return {
    sanitizedDataUrl: dataUrl,
    exifStripped: false,
    byteSize: parsed.buffer.length,
    format: "unknown",
  };
}

export type PreVlmImageGuardResult = {
  sanitizedImageUri: string;
  exifStripped: boolean;
  localOcrApplied: boolean;
  redactedRegionCount: number;
  guardMode: "local_ocr_masked" | "metadata_stripped";
};

/**
 * Pre-VLM privacy gate:
 * 1) Always strips JPEG EXIF/GPS/COM and PNG text/eXIf metadata in memory.
 * 2) When LOCAL_OCR_REDACT_URL is configured (local RapidOCR/PaddleOCR ONNX sidecar),
 *    forwards the image to the local-only endpoint for pixel bbox masking and fails closed
 *    if that sidecar is unreachable (never silently uploads raw uninspected images).
 */
export async function sanitizeImageBeforeVlm(params: {
  imageUri: string;
  mimeType: string;
  fetchFn?: typeof fetch;
}): Promise<PreVlmImageGuardResult> {
  const stripped = stripImageMetadata(params.imageUri);
  const localOcrUrl = process.env.LOCAL_OCR_REDACT_URL?.trim();

  if (localOcrUrl) {
    const parsedUrl = new URL(localOcrUrl);
    if (
      !["localhost", "127.0.0.1", "::1"].includes(parsedUrl.hostname)
    ) {
      throw new Error(
        "LOCAL_OCR_REDACT_URL 必须指向本机回环地址以防止未脱敏原图外泄",
      );
    }
    const fetchFn = params.fetchFn ?? globalThis.fetch;
    const response = await fetchFn(localOcrUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageUri: stripped.sanitizedDataUrl,
        mimeType: params.mimeType,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new Error(
        `本地 OCR 预脱敏服务不可用（HTTP ${response.status}），已拦截原图上传`,
      );
    }
    const payload = (await response.json()) as {
      sanitizedImageUri?: string;
      redactedRegionCount?: number;
    };
    if (!payload.sanitizedImageUri) {
      throw new Error("本地 OCR 预脱敏服务未返回有效图像，已拦截原图上传");
    }
    return {
      sanitizedImageUri: payload.sanitizedImageUri,
      exifStripped: stripped.exifStripped,
      localOcrApplied: true,
      redactedRegionCount: payload.redactedRegionCount ?? 0,
      guardMode: "local_ocr_masked",
    };
  }

  return {
    sanitizedImageUri: stripped.sanitizedDataUrl,
    exifStripped: stripped.exifStripped,
    localOcrApplied: false,
    redactedRegionCount: 0,
    guardMode: "metadata_stripped",
  };
}
