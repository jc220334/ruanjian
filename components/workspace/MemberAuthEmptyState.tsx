"use client";

import Link from "next/link";
import type { FormEvent } from "react";
import { IconPlus, IconUsers } from "@/components/ui-icons";

export function MemberAuthEmptyState({
  recoveryInput,
  onRecoveryInputChange,
  onRecover,
  busy,
  inlineError,
}: {
  recoveryInput: string;
  onRecoveryInputChange: (val: string) => void;
  onRecover: (e: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  inlineError?: string | null;
}) {
  return (
    <section className="member-empty-state" aria-label="成员身份验证">
      <div className="member-empty-head">
        <span className="member-empty-icon" aria-hidden="true">
          <IconUsers size={22} />
        </span>
        <div>
          <h2>你还不是这趟旅行的成员</h2>
          <p>
            向发起人要一份邀请链接就能直接加入；如果之前加入过，输入 12 位恢复码即可找回原身份。
          </p>
        </div>
      </div>

      <form className="member-empty-recover" onSubmit={onRecover}>
        <label>
          输入恢复码
          <input
            value={recoveryInput}
            disabled={busy}
            required
            placeholder="例如：AB12-CD34-EF56"
            onChange={(e) => onRecoveryInputChange(e.target.value)}
          />
        </label>
        {inlineError && (
          <p className="member-empty-error" role="alert">
            {inlineError}
          </p>
        )}
        <div className="member-empty-actions">
          <button
            type="submit"
            className="primary"
            disabled={busy || !recoveryInput.trim()}
          >
            {busy ? "正在找回…" : "找回身份"}
          </button>
          <Link className="button" href="/trips/new">
            <IconPlus size={15} />
            <span>新建旅行</span>
          </Link>
          <Link className="button" href="/">
            返回发现页
          </Link>
        </div>
      </form>
    </section>
  );
}
