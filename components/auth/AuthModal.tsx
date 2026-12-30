"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { BrandMark } from "@/components/brand-mark";
import {
  IconAlert,
  IconArrowRight,
  IconCheckCircle,
  IconEye,
  IconGitBranch,
  IconMapPin,
  IconRefresh,
  IconWallet,
  IconX,
} from "@/components/ui-icons";

type AuthTab = "phone" | "email" | "password" | "oauth";

type EnabledProviders = {
  phone_otp: boolean;
  email_otp: boolean;
  password: boolean;
  wechat_open: boolean;
  wechat_mini: boolean;
  github: boolean;
  guest_upgrade: boolean;
};

export type AuthUser = {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
  maskedContact: string | null;
  identities: Array<{ provider: string }>;
};

export function sanitizeRedirectPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\")
  ) {
    return "/";
  }
  if (
    trimmed === "/auth" ||
    trimmed.startsWith("/auth?") ||
    trimmed.startsWith("/auth/")
  ) {
    return "/";
  }
  return trimmed;
}

function WeChatIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M9.6 4C5.4 4 2 6.86 2 10.38c0 1.98 1.07 3.74 2.74 4.91l-.7 2.1 2.43-1.22c.99.32 2.04.51 3.13.51.31 0 .62-.02.92-.05a5.65 5.65 0 0 1-.27-1.71c0-3.32 3.1-6.01 6.92-6.01.36 0 .71.03 1.05.08C17.46 5.95 13.9 4 9.6 4Z"
        fill="currentColor"
      />
      <path
        d="M22 14.92c0-2.76-2.62-5-5.85-5s-5.85 2.24-5.85 5 2.62 5 5.85 5c.82 0 1.61-.15 2.33-.42l1.89.95-.53-1.64c1.31-.94 2.16-2.34 2.16-3.89Z"
        fill="currentColor"
        opacity="0.82"
      />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 2C6.48 2 2 6.48 2 12c0 4.42 2.87 8.17 6.84 9.49.5.09.68-.22.68-.48 0-.24-.01-.87-.01-1.71-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.64 0 0 .84-.27 2.75 1.02a9.6 9.6 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.37.2 2.39.1 2.64.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85 0 1.34-.01 2.41-.01 2.74 0 .27.18.58.69.48A10 10 0 0 0 22 12c0-5.52-4.48-10-10-10Z" />
    </svg>
  );
}

const AUTH_TABS: ReadonlyArray<[AuthTab, string]> = [
  ["phone", "手机号"],
  ["email", "邮箱"],
  ["password", "密码"],
  ["oauth", "微信/三方"],
];

export function AuthPanel({
  bindTripId,
  onAuthenticated,
  onClose,
  title,
  subtitle,
  redirectTo = "/",
  initialError = null,
}: {
  bindTripId?: string;
  onAuthenticated?: (user: AuthUser) => void;
  onClose?: () => void;
  title?: string;
  subtitle?: string;
  redirectTo?: string;
  initialError?: string | null;
}) {
  const idPrefix = useId();
  const [tab, setTab] = useState<AuthTab>("phone");
  const [providers, setProviders] = useState<EnabledProviders>({
    phone_otp: true,
    email_otp: true,
    password: true,
    wechat_open: false,
    wechat_mini: false,
    github: false,
    guest_upgrade: true,
  });
  const [target, setTarget] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialError);

  const headingText =
    title ?? (bindTripId ? "登录 / 升级正式账号" : "欢迎回到漫游志");
  const subtitleText =
    subtitle ??
    (bindTripId
      ? "绑定正式账号后，当前游客行程与账本会自动跨设备保留。"
      : "使用手机号、邮箱、密码或第三方账号登录，同步你的周末行程。");

  useEffect(() => {
    let active = true;
    void fetch("/api/auth/providers")
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!active || !payload?.data?.providers) return;
        setProviders(payload.data.providers as EnabledProviders);
      })
      .catch(() => {
        // Keep safe defaults
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(
      () => setCountdown((c) => Math.max(0, c - 1)),
      1000,
    );
    return () => clearTimeout(timer);
  }, [countdown]);

  async function handleSendOtp(channel: "sms" | "email") {
    setError(null);
    setMessage(null);
    if (!target.trim()) {
      setError(channel === "sms" ? "请先输入手机号" : "请先输入邮箱地址");
      return;
    }
    setSendingOtp(true);
    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel,
          target: target.trim(),
          purpose: "login",
        }),
      });
      const json = (await res.json()) as {
        data?: { maskedTarget: string; devCode?: string };
        error?: { message: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "验证码发送失败，请稍后重试");
        return;
      }
      setCountdown(60);
      setMessage(
        json.data?.devCode
          ? `测试验证码已生成：${json.data.devCode}（仅开发环境可见）`
          : `验证码已发送至 ${json.data?.maskedTarget ?? target.trim()}`,
      );
    } catch {
      setError("网络异常，请检查连接后重试");
    } finally {
      setSendingOtp(false);
    }
  }

  async function handleVerifyOtp(channel: "sms" | "email") {
    setError(null);
    setMessage(null);
    if (!target.trim() || !code.trim()) {
      setError("请输入账号与 6 位验证码");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel,
          target: target.trim(),
          code: code.trim(),
          displayName: displayName.trim() || undefined,
          bindTripId,
        }),
      });
      const json = (await res.json()) as {
        data?: { user: AuthUser; upgradedGuest: boolean };
        error?: { message: string };
      };
      if (!res.ok || !json.data?.user) {
        setError(json.error?.message ?? "验证失败，请核对验证码后重试");
        return;
      }
      setMessage(
        json.data.upgradedGuest
          ? "登录成功，当前游客行程已同步至你的账号"
          : "登录成功，正在进入漫游志…",
      );
      onAuthenticated?.(json.data.user);
    } catch {
      setError("网络异常，请检查连接后重试");
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordSubmit() {
    setError(null);
    setMessage(null);
    if (!target.trim() || !password) {
      setError("请输入账号与密码");
      return;
    }
    setBusy(true);
    try {
      const endpoint = isRegisterMode
        ? "/api/auth/password/register"
        : "/api/auth/password/login";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contact: target.trim(),
          password,
          ...(isRegisterMode
            ? { displayName: displayName.trim() || "漫游旅人" }
            : {}),
          bindTripId,
        }),
      });
      const json = (await res.json()) as {
        data?: { user: AuthUser; upgradedGuest: boolean };
        error?: { message: string };
      };
      if (!res.ok || !json.data?.user) {
        setError(json.error?.message ?? "操作失败，请检查输入信息");
        return;
      }
      setMessage(
        isRegisterMode
          ? "注册并登录成功，正在进入漫游志…"
          : "登录成功，正在进入漫游志…",
      );
      onAuthenticated?.(json.data.user);
    } catch {
      setError("网络异常，请检查连接后重试");
    } finally {
      setBusy(false);
    }
  }

  function startOAuth(provider: "wechat_open" | "github") {
    const safeRedirect = sanitizeRedirectPath(redirectTo);
    const q = new URLSearchParams({ redirectTo: safeRedirect });
    if (bindTripId) q.set("bindTripId", bindTripId);
    const anchor = document.createElement("a");
    anchor.href = `/api/auth/oauth/${provider}/start?${q.toString()}`;
    anchor.click();
  }

  const targetInputId = `${idPrefix}-target`;
  const codeInputId = `${idPrefix}-code`;
  const displayNameInputId = `${idPrefix}-name`;
  const passwordInputId = `${idPrefix}-password`;
  const headingId = `${idPrefix}-heading`;

  return (
    <div className="auth-card">
      <div className="auth-card-head">
        <div className="auth-card-titles">
          <h2 id={headingId} className="auth-card-title">
            {headingText}
          </h2>
          <p className="auth-card-subtitle">{subtitleText}</p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="auth-close-btn"
            aria-label="关闭登录窗口"
          >
            <IconX size={16} />
          </button>
        )}
      </div>

      <div className="auth-tabs" role="tablist" aria-label="登录方式">
        {AUTH_TABS.map(([key, label]) => {
          const isActive = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                setTab(key);
                setError(null);
                setMessage(null);
              }}
              className={isActive ? "auth-tab is-active" : "auth-tab"}
            >
              {label}
            </button>
          );
        })}
      </div>

      {(tab === "phone" || tab === "email") && (
        <form
          className="auth-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleVerifyOtp(tab === "phone" ? "sms" : "email");
          }}
          noValidate
        >
          <div className="auth-field">
            <label htmlFor={targetInputId} className="auth-label">
              <span>{tab === "phone" ? "手机号" : "邮箱地址"}</span>
            </label>
            <input
              id={targetInputId}
              type={tab === "phone" ? "tel" : "email"}
              autoComplete={tab === "phone" ? "tel" : "email"}
              inputMode={tab === "phone" ? "tel" : "email"}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={
                tab === "phone" ? "请输入 11 位手机号" : "name@example.com"
              }
              className="auth-input"
            />
          </div>

          <div className="auth-field">
            <label htmlFor={codeInputId} className="auth-label">
              <span>验证码</span>
            </label>
            <div className="auth-otp-row">
              <input
                id={codeInputId}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="6 位数字"
                maxLength={8}
                className="auth-input auth-input-code"
              />
              <button
                type="button"
                disabled={busy || sendingOtp || countdown > 0}
                onClick={() =>
                  void handleSendOtp(tab === "phone" ? "sms" : "email")
                }
                className="auth-otp-btn"
              >
                {sendingOtp
                  ? "发送中…"
                  : countdown > 0
                    ? `${countdown}s 后重试`
                    : "获取验证码"}
              </button>
            </div>
          </div>

          <div className="auth-field">
            <label htmlFor={displayNameInputId} className="auth-label">
              <span>旅人昵称</span>
              <span className="auth-label-optional">首次登录可选</span>
            </label>
            <input
              id={displayNameInputId}
              type="text"
              autoComplete="nickname"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="例如：林屿"
              className="auth-input"
            />
          </div>

          <button
            type="submit"
            disabled={busy || !target.trim() || !code.trim()}
            className="auth-submit-btn"
          >
            {busy && <span className="auth-spinner" aria-hidden="true" />}
            <span>{busy ? "正在验证…" : "验证码登录 / 注册"}</span>
          </button>
        </form>
      )}

      {tab === "password" && (
        <form
          className="auth-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handlePasswordSubmit();
          }}
          noValidate
        >
          <div className="auth-field">
            <label htmlFor={targetInputId} className="auth-label">
              <span>手机号或邮箱</span>
            </label>
            <input
              id={targetInputId}
              type="text"
              autoComplete="username"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="请输入已注册的手机号或邮箱"
              className="auth-input"
            />
          </div>

          {isRegisterMode && (
            <div className="auth-field">
              <label htmlFor={displayNameInputId} className="auth-label">
                <span>设置昵称</span>
              </label>
              <input
                id={displayNameInputId}
                type="text"
                autoComplete="nickname"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="例如：阿泽"
                className="auth-input"
              />
            </div>
          )}

          <div className="auth-field">
            <label htmlFor={passwordInputId} className="auth-label">
              <span>{isRegisterMode ? "设置密码" : "登录密码"}</span>
              {isRegisterMode && (
                <span className="auth-label-optional">至少 8 位</span>
              )}
            </label>
            <div className="auth-password-wrap">
              <input
                id={passwordInputId}
                type={showPassword ? "text" : "password"}
                autoComplete={
                  isRegisterMode ? "new-password" : "current-password"
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isRegisterMode ? "至少 8 位字符" : "请输入密码"}
                className="auth-input"
              />
              <button
                type="button"
                className="auth-password-toggle"
                aria-label={showPassword ? "隐藏密码" : "显示密码"}
                onClick={() => setShowPassword((v) => !v)}
              >
                <IconEye size={16} />
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy || !target.trim() || !password}
            className="auth-submit-btn"
          >
            {busy && <span className="auth-spinner" aria-hidden="true" />}
            <span>
              {busy
                ? isRegisterMode
                  ? "正在创建账号…"
                  : "正在登录…"
                : isRegisterMode
                  ? "注册并登录"
                  : "登录漫游志"}
            </span>
          </button>

          <div className="auth-switch-row">
            <button
              type="button"
              onClick={() => {
                setIsRegisterMode((v) => !v);
                setError(null);
                setMessage(null);
              }}
              className="auth-text-link"
            >
              {isRegisterMode ? (
                <>
                  已有账号？<strong>切换至密码登录</strong>
                </>
              ) : (
                <>
                  还没有账号？<strong>立即创建新账号</strong>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {tab === "oauth" && (
        <div className="auth-oauth-list">
          <button
            type="button"
            disabled={!providers.wechat_open}
            onClick={() => startOAuth("wechat_open")}
            className="auth-oauth-btn is-wechat"
          >
            <span className="auth-oauth-btn-left">
              <span className="auth-oauth-icon">
                <WeChatIcon />
              </span>
              <span>微信扫码登录</span>
            </span>
            <span
              className={
                providers.wechat_open
                  ? "auth-oauth-status is-ready"
                  : "auth-oauth-status"
              }
            >
              {providers.wechat_open ? "可使用" : "待配置 AppID"}
            </span>
          </button>

          <button
            type="button"
            disabled={!providers.github}
            onClick={() => startOAuth("github")}
            className="auth-oauth-btn is-github"
          >
            <span className="auth-oauth-btn-left">
              <span className="auth-oauth-icon">
                <GitHubIcon />
              </span>
              <span>GitHub 账号登录</span>
            </span>
            <span
              className={
                providers.github
                  ? "auth-oauth-status is-ready"
                  : "auth-oauth-status"
              }
            >
              {providers.github ? "可使用" : "待配置 ClientID"}
            </span>
          </button>

          {!providers.wechat_open && !providers.github && (
            <p className="auth-oauth-note">
              当前环境尚未配置第三方 OAuth 凭据，可先使用手机号、邮箱验证码或密码登录。
            </p>
          )}
        </div>
      )}

      {error && (
        <p className="auth-alert is-error" role="alert">
          <IconAlert size={15} />
          <span>{error}</span>
        </p>
      )}
      {message && (
        <p className="auth-alert is-success" role="status">
          <IconCheckCircle size={15} />
          <span>{message}</span>
        </p>
      )}
    </div>
  );
}

export function AuthModal({
  open,
  bindTripId,
  onClose,
  onAuthenticated,
}: {
  open: boolean;
  bindTripId?: string;
  onClose: () => void;
  onAuthenticated?: (user: AuthUser) => void;
}) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="auth-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="登录或升级正式账号"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="auth-modal-dialog">
        <AuthPanel
          bindTripId={bindTripId}
          onClose={onClose}
          onAuthenticated={(user) => {
            onAuthenticated?.(user);
            onClose();
          }}
        />
      </div>
    </div>
  );
}

export function AuthPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = sanitizeRedirectPath(searchParams.get("redirect"));
  const initialError = searchParams.get("error");

  return (
    <main className="auth-split-layout">
      <section className="auth-showcase" aria-label="漫游志旅行协作介绍">
        <Image
          src="/images/china/qingdao-xiaoyushan.jpg"
          alt="青岛小鱼山俯瞰红瓦海湾与金色海岸线"
          fill
          priority
          sizes="(max-width: 980px) 100vw, 55vw"
          className="auth-showcase-img"
        />
        <div className="auth-showcase-scrim" aria-hidden="true" />

        <div className="auth-showcase-top">
          <div className="auth-showcase-badge">
            <BrandMark />
            <span>漫游志</span>
          </div>
          <span className="auth-showcase-location">
            <IconMapPin size={13} />
            <span>青岛 · 小鱼山海湾</span>
          </span>
        </div>

        <div className="auth-showcase-body">
          <h1 className="auth-showcase-headline">
            每一次周末出发，都有默契同行
          </h1>
          <p className="auth-showcase-lead">
            看实景、定路线、分预算，和同伴在同一份行程画布里从容达成共识。
          </p>

          <ul className="auth-highlights">
            <li className="auth-highlight-item">
              <span className="auth-highlight-icon">
                <IconRefresh size={15} />
              </span>
              <span>跨设备同步行程收藏</span>
            </li>
            <li className="auth-highlight-item">
              <span className="auth-highlight-icon">
                <IconGitBranch size={15} />
              </span>
              <span>多人实时分轨协作</span>
            </li>
            <li className="auth-highlight-item">
              <span className="auth-highlight-icon">
                <IconWallet size={15} />
              </span>
              <span>私密预算与透明 AA 账本</span>
            </li>
          </ul>

          <div className="auth-preview-chip">
            <Image
              src="/images/china/qingdao-xiaomaidao.jpg"
              alt="青岛小麦岛"
              width={44}
              height={44}
              className="auth-preview-thumb"
            />
            <div className="auth-preview-copy">
              <span className="auth-preview-title">青岛 2 天海风慢游</span>
              <span className="auth-preview-meta">
                <span className="live-pulse-dot" aria-hidden="true" />
                <span>5 位同伴已同步</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="auth-panel-column" aria-label="账号登录">
        <div className="auth-panel-wrap">
          <AuthPanel
            redirectTo={redirectTarget}
            initialError={initialError}
            onAuthenticated={() => {
              router.push(redirectTarget);
              router.refresh();
            }}
          />

          <p className="auth-guest-row">
            <Link href="/" className="auth-guest-link">
              <span>先以游客身份探索周末灵感</span>
              <IconArrowRight size={14} />
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
