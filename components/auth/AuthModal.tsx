"use client";

import { useEffect, useState } from "react";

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

type AuthUser = {
  id: string;
  displayName: string;
  maskedContact: string | null;
  identities: Array<{ provider: string }>;
};

export function AuthPanel({
  bindTripId,
  onAuthenticated,
  onClose,
}: {
  bindTripId?: string;
  onAuthenticated?: (user: AuthUser) => void;
  onClose?: () => void;
}) {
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
  const [displayName, setDisplayName] = useState("");
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/auth/providers")
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!active || !payload?.data?.providers) return;
        setProviders(payload.data.providers as EnabledProviders);
      })
      .catch(() => {
        // Keep defaults
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  async function handleSendOtp(channel: "sms" | "email") {
    setError(null);
    setMessage(null);
    if (!target.trim()) {
      setError(channel === "sms" ? "请输入手机号" : "请输入邮箱地址");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel, target: target.trim(), purpose: "login" }),
      });
      const json = (await res.json()) as {
        data?: { maskedTarget: string; devCode?: string };
        error?: { message: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "验证码发送失败");
        return;
      }
      setCountdown(60);
      setMessage(
        json.data?.devCode
          ? `测试验证码已生成：${json.data.devCode}（仅开发环境显示）`
          : `验证码已发送至 ${json.data?.maskedTarget ?? target}`,
      );
    } catch {
      setError("网络异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(channel: "sms" | "email") {
    setError(null);
    setMessage(null);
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
        setError(json.error?.message ?? "登录失败");
        return;
      }
      setMessage(
        json.data.upgradedGuest
          ? "登录成功，当前游客行程已同步至你的账号"
          : "登录成功",
      );
      onAuthenticated?.(json.data.user);
    } catch {
      setError("网络异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordSubmit() {
    setError(null);
    setMessage(null);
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
          ...(isRegisterMode ? { displayName: displayName.trim() || "漫游旅人" } : {}),
          bindTripId,
        }),
      });
      const json = (await res.json()) as {
        data?: { user: AuthUser; upgradedGuest: boolean };
        error?: { message: string };
      };
      if (!res.ok || !json.data?.user) {
        setError(json.error?.message ?? "操作失败");
        return;
      }
      setMessage(isRegisterMode ? "注册并登录成功" : "登录成功");
      onAuthenticated?.(json.data.user);
    } catch {
      setError("网络异常，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  function startOAuth(provider: "wechat_open" | "github") {
    const q = new URLSearchParams({ redirectTo: "/" });
    if (bindTripId) q.set("bindTripId", bindTripId);
    const anchor = document.createElement("a");
    anchor.href = `/api/auth/oauth/${provider}/start?${q.toString()}`;
    anchor.click();
  }

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            登录 / 升级正式账号
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            支持多种登录方式，当前游客行程可在登录后自动跨设备同步
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="关闭登录窗口"
          >
            ✕
          </button>
        )}
      </div>

      <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 text-xs font-medium dark:bg-slate-800">
        {(
          [
            ["phone", "手机号"],
            ["email", "邮箱"],
            ["password", "密码"],
            ["oauth", "微信/三方"],
          ] as Array<[AuthTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setTab(key);
              setError(null);
              setMessage(null);
            }}
            className={
              tab === key
                ? "rounded-lg bg-white py-2 text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100"
                : "rounded-lg py-2 text-slate-600 hover:text-slate-900 dark:text-slate-300"
            }
          >
            {label}
          </button>
        ))}
      </div>

      {(tab === "phone" || tab === "email") && (
        <div className="space-y-3">
          <input
            type={tab === "phone" ? "tel" : "email"}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder={tab === "phone" ? "请输入 11 位手机号" : "请输入邮箱地址"}
            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950"
          />
          <div className="flex gap-2">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="请输入 6 位验证码"
              maxLength={8}
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="button"
              disabled={busy || countdown > 0}
              onClick={() => void handleSendOtp(tab === "phone" ? "sms" : "email")}
              className="whitespace-nowrap rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              {countdown > 0 ? `${countdown}s 后重试` : "获取验证码"}
            </button>
          </div>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="昵称（首次登录可选）"
            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="button"
            disabled={busy || !target.trim() || !code.trim()}
            onClick={() => void handleVerifyOtp(tab === "phone" ? "sms" : "email")}
            className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-900"
          >
            {busy ? "验证中..." : "验证码登录 / 注册"}
          </button>
        </div>
      )}

      {tab === "password" && (
        <div className="space-y-3">
          <input
            type="text"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="手机号或邮箱"
            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950"
          />
          {isRegisterMode && (
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="设置昵称"
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950"
            />
          )}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={isRegisterMode ? "设置密码（至少 8 位）" : "请输入密码"}
            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="button"
            disabled={busy || !target.trim() || !password}
            onClick={() => void handlePasswordSubmit()}
            className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-900"
          >
            {busy ? "提交中..." : isRegisterMode ? "注册并登录" : "密码登录"}
          </button>
          <button
            type="button"
            onClick={() => setIsRegisterMode((v) => !v)}
            className="w-full text-center text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
          >
            {isRegisterMode ? "已有账号？切换至密码登录" : "没有账号？点击创建新账号"}
          </button>
        </div>
      )}

      {tab === "oauth" && (
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={!providers.wechat_open}
            onClick={() => startOAuth("wechat_open")}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 py-2.5 text-sm font-medium text-emerald-800 disabled:opacity-50 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
          >
            <span>{providers.wechat_open ? "微信扫码登录" : "微信扫码登录（待配置 AppID）"}</span>
          </button>
          <button
            type="button"
            disabled={!providers.github}
            onClick={() => startOAuth("github")}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-sm font-medium text-slate-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <span>{providers.github ? "GitHub 账号登录" : "GitHub 登录（待配置 ClientID）"}</span>
          </button>
        </div>
      )}

      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}
      {message && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
          {message}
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
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md">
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
