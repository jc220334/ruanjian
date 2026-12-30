import { createHash, createHmac, randomUUID } from "node:crypto";

import { logger } from "@/lib/infra/logger";

export type SmsProviderKind = "aliyun" | "tencent" | "mock";

export function resolveSmsProvider(): SmsProviderKind {
  const raw = (process.env.SMS_PROVIDER ?? "").trim().toLowerCase();
  if (raw === "aliyun") return "aliyun";
  if (raw === "tencent") return "tencent";
  if (raw === "mock") return "mock";
  if (
    process.env.ALIYUN_SMS_ACCESS_KEY_ID?.trim() &&
    process.env.ALIYUN_SMS_ACCESS_KEY_SECRET?.trim() &&
    process.env.ALIYUN_SMS_SIGN_NAME?.trim() &&
    process.env.ALIYUN_SMS_TEMPLATE_CODE?.trim()
  ) {
    return "aliyun";
  }
  if (
    process.env.TENCENT_SMS_SECRET_ID?.trim() &&
    process.env.TENCENT_SMS_SECRET_KEY?.trim() &&
    process.env.TENCENT_SMS_SDK_APP_ID?.trim() &&
    process.env.TENCENT_SMS_SIGN_NAME?.trim() &&
    process.env.TENCENT_SMS_TEMPLATE_ID?.trim()
  ) {
    return "tencent";
  }
  return "mock";
}

export function isSmsConfigured(): boolean {
  const provider = resolveSmsProvider();
  return provider !== "mock" || process.env.NODE_ENV !== "production";
}

function percentEncode(str: string): string {
  return encodeURIComponent(str)
    .replace(/\+/g, "%20")
    .replace(/\*/g, "%2A")
    .replace(/%7E/g, "~");
}

async function sendViaAliyunSms(params: {
  phone: string;
  code: string;
  fetchFn: typeof fetch;
}): Promise<void> {
  const accessKeyId = process.env.ALIYUN_SMS_ACCESS_KEY_ID?.trim();
  const accessKeySecret = process.env.ALIYUN_SMS_ACCESS_KEY_SECRET?.trim();
  const signName = process.env.ALIYUN_SMS_SIGN_NAME?.trim();
  const templateCode = process.env.ALIYUN_SMS_TEMPLATE_CODE?.trim();
  if (!accessKeyId || !accessKeySecret || !signName || !templateCode) {
    throw new Error("阿里云短信配置不完整");
  }

  const queryParams: Record<string, string> = {
    AccessKeyId: accessKeyId,
    Action: "SendSms",
    Format: "JSON",
    PhoneNumbers: params.phone,
    RegionId: process.env.ALIYUN_SMS_REGION?.trim() || "cn-hangzhou",
    SignName: signName,
    SignatureMethod: "HMAC-SHA1",
    SignatureNonce: randomUUID(),
    SignatureVersion: "1.0",
    TemplateCode: templateCode,
    TemplateParam: JSON.stringify({ code: params.code }),
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    Version: "2017-05-25",
  };

  const sortedQuery = Object.keys(queryParams)
    .sort()
    .map((k) => `${percentEncode(k)}=${percentEncode(queryParams[k]!)}`)
    .join("&");

  const stringToSign = `GET&${percentEncode("/")}&${percentEncode(sortedQuery)}`;
  const signature = createHmac("sha1", `${accessKeySecret}&`)
    .update(stringToSign)
    .digest("base64");

  const endpoint = `https://dysmsapi.aliyuncs.com/?Signature=${percentEncode(signature)}&${sortedQuery}`;
  const res = await params.fetchFn(endpoint, {
    method: "GET",
    signal: AbortSignal.timeout(8_000),
  });
  const data = (await res.json()) as { Code?: string; Message?: string };
  if (!res.ok || data.Code !== "OK") {
    throw new Error(`阿里云短信发送失败：${data.Message || data.Code || res.status}`);
  }
}

function sha256Hex(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

async function sendViaTencentSms(params: {
  phone: string;
  code: string;
  fetchFn: typeof fetch;
}): Promise<void> {
  const secretId = process.env.TENCENT_SMS_SECRET_ID?.trim();
  const secretKey = process.env.TENCENT_SMS_SECRET_KEY?.trim();
  const sdkAppId = process.env.TENCENT_SMS_SDK_APP_ID?.trim();
  const signName = process.env.TENCENT_SMS_SIGN_NAME?.trim();
  const templateId = process.env.TENCENT_SMS_TEMPLATE_ID?.trim();
  if (!secretId || !secretKey || !sdkAppId || !signName || !templateId) {
    throw new Error("腾讯云短信配置不完整");
  }

  const host = "sms.tencentcloudapi.com";
  const service = "sms";
  const action = "SendSms";
  const version = "2021-01-11";
  const region = process.env.TENCENT_SMS_REGION?.trim() || "ap-guangzhou";
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);

  const normalizedPhone = params.phone.startsWith("+")
    ? params.phone
    : `+86${params.phone}`;
  const payload = JSON.stringify({
    PhoneNumberSet: [normalizedPhone],
    SmsSdkAppId: sdkAppId,
    SignName: signName,
    TemplateId: templateId,
    TemplateParamSet: [params.code],
  });

  const canonicalHeaders = `content-type:application/json; charset=utf-8\nhost:${host}\nx-tc-action:${action.toLowerCase()}\n`;
  const signedHeaders = "content-type;host;x-tc-action";
  const canonicalRequest = [
    "POST",
    "/",
    "",
    canonicalHeaders,
    signedHeaders,
    sha256Hex(payload),
  ].join("\n");

  const credentialScope = `${date}/${service}/tc3_request`;
  const stringToSign = [
    "TC3-HMAC-SHA256",
    String(timestamp),
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const secretDate = hmacSha256(`TC3${secretKey}`, date);
  const secretService = hmacSha256(secretDate, service);
  const secretSigning = hmacSha256(secretService, "tc3_request");
  const signature = createHmac("sha256", secretSigning)
    .update(stringToSign)
    .digest("hex");

  const authorization = `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await params.fetchFn(`https://${host}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      Host: host,
      "X-TC-Action": action,
      "X-TC-Version": version,
      "X-TC-Timestamp": String(timestamp),
      "X-TC-Region": region,
      Authorization: authorization,
    },
    body: payload,
    signal: AbortSignal.timeout(8_000),
  });

  const data = (await res.json()) as {
    Response?: {
      Error?: { Code?: string; Message?: string };
      SendStatusSet?: Array<{ Code?: string; Message?: string }>;
    };
  };

  if (!res.ok || data.Response?.Error) {
    throw new Error(
      `腾讯云短信发送失败：${data.Response?.Error?.Message || res.status}`,
    );
  }
  const status = data.Response?.SendStatusSet?.[0];
  if (status && status.Code !== "Ok") {
    throw new Error(`腾讯云短信发送失败：${status.Message || status.Code}`);
  }
}

export async function sendSmsVerificationCode(params: {
  phone: string;
  code: string;
  fetchFn?: typeof fetch;
}): Promise<{ provider: SmsProviderKind; delivered: boolean; devCode?: string }> {
  const provider = resolveSmsProvider();
  const fetchFn = params.fetchFn ?? globalThis.fetch;

  if (provider === "aliyun") {
    await sendViaAliyunSms({ phone: params.phone, code: params.code, fetchFn });
    return { provider, delivered: true };
  }

  if (provider === "tencent") {
    await sendViaTencentSms({ phone: params.phone, code: params.code, fetchFn });
    return { provider, delivered: true };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("生产环境尚未配置短信通道（ALIYUN_SMS_* 或 TENCENT_SMS_*）");
  }

  logger.info(
    { phoneSuffix: params.phone.slice(-4), codePreview: "[DEV_ONLY]" },
    "Mock SMS verification code generated for non-production testing",
  );
  return { provider: "mock", delivered: false, devCode: params.code };
}
