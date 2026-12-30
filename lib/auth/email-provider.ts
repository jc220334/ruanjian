import nodemailer, { type Transporter } from "nodemailer";

import { logger } from "@/lib/infra/logger";

export type EmailProviderKind = "smtp" | "mock";

let cachedTransport: { key: string; transporter: Transporter } | null = null;

export function resolveEmailProvider(): EmailProviderKind {
  const raw = (process.env.EMAIL_PROVIDER ?? "").trim().toLowerCase();
  if (raw === "mock") return "mock";
  if (
    process.env.SMTP_HOST?.trim() &&
    process.env.SMTP_USER?.trim() &&
    process.env.SMTP_PASS?.trim()
  ) {
    return "smtp";
  }
  return "mock";
}

export function isEmailConfigured(): boolean {
  return resolveEmailProvider() !== "mock" || process.env.NODE_ENV !== "production";
}

function getSmtpTransporter(): { transporter: Transporter; from: string } {
  const host = process.env.SMTP_HOST?.trim() ?? "";
  const port = Number(process.env.SMTP_PORT ?? 465);
  const secure =
    process.env.SMTP_SECURE !== undefined
      ? process.env.SMTP_SECURE === "true"
      : port === 465;
  const user = process.env.SMTP_USER?.trim() ?? "";
  const pass = process.env.SMTP_PASS?.trim() ?? "";
  const from = process.env.SMTP_FROM?.trim() || `漫游志 <${user}>`;
  const key = `${host}:${port}:${secure}:${user}`;

  if (cachedTransport?.key !== key) {
    cachedTransport = {
      key,
      transporter: nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
        connectionTimeout: 8_000,
        greetingTimeout: 8_000,
      }),
    };
  }
  return { transporter: cachedTransport.transporter, from };
}

export async function sendEmailVerificationCode(params: {
  email: string;
  code: string;
  purpose: "login" | "bind" | "reset";
}): Promise<{ provider: EmailProviderKind; delivered: boolean; devCode?: string }> {
  const provider = resolveEmailProvider();

  if (provider === "mock") {
    if (process.env.NODE_ENV === "production") {
      throw new Error("生产环境尚未配置 SMTP 邮件服务（SMTP_HOST / SMTP_USER / SMTP_PASS）");
    }
    logger.info(
      { emailDomain: params.email.split("@")[1] ?? "" },
      "Mock email verification code generated for non-production testing",
    );
    return { provider: "mock", delivered: false, devCode: params.code };
  }

  const { transporter, from } = getSmtpTransporter();
  const purposeLabel =
    params.purpose === "bind"
      ? "绑定邮箱"
      : params.purpose === "reset"
        ? "重置密码"
        : "登录 / 注册";

  await transporter.sendMail({
    from,
    to: params.email,
    subject: `【漫游志】你的${purposeLabel}验证码：${params.code}`,
    text: `你的漫游志验证码是 ${params.code}，5 分钟内有效。请勿泄露给他人。`,
    html: `<div style="font-family:sans-serif;line-height:1.6;color:#0f172a">
      <h2 style="margin:0 0 8px">漫游志 · ${purposeLabel}</h2>
      <p>你的验证码为：</p>
      <p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:12px 0;color:#1d4ed8">${params.code}</p>
      <p style="color:#64748b;font-size:13px">验证码 5 分钟内有效，如非本人操作请忽略。</p>
    </div>`,
  });

  return { provider: "smtp", delivered: true };
}
