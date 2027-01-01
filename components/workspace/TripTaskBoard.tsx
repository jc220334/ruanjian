"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { IconCheck, IconPlus, IconTrash } from "@/components/ui-icons";
import { createClientId } from "@/lib/client-id";
import { enqueueOfflineMutation } from "@/lib/offline/trip-snapshot-db";
import { dateTime, request, RequestError } from "@/lib/web-client";
import type {
  MemberSession,
  TripTaskItem,
  TripWorkspaceV04,
} from "@/types/trip";

const PRESET_TASKS = [
  "带充电宝与数据线",
  "订民宿并确认入住时间",
  "抢往返高铁票",
  "备折叠伞与薄外套",
];

export function TripTaskBoard({
  tripId,
  member,
  workspace,
  mine,
  initialTasks,
  onTasksChange,
}: {
  tripId: string;
  member: MemberSession;
  workspace: TripWorkspaceV04 | null;
  mine: boolean;
  initialTasks?: TripTaskItem[];
  onTasksChange?: (tasks: TripTaskItem[]) => void;
}) {
  const prefix = `/api/trips/${encodeURIComponent(tripId)}`;
  const [tasks, setTasks] = useState<TripTaskItem[]>(initialTasks ?? []);
  const [loading, setLoading] = useState(!(initialTasks && initialTasks.length > 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offlineHint, setOfflineHint] = useState("");
  const [newTitle, setNewTitle] = useState("");

  const memberName = (id: string | null) => {
    if (!id) return "待认领";
    return workspace?.members.find((m) => m.id === id)?.name ?? "团队成员";
  };

  const applyTasks = useCallback(
    (next: TripTaskItem[]) => {
      setTasks(next);
      onTasksChange?.(next);
    },
    [onTasksChange],
  );

  useEffect(() => {
    let active = true;
    request<{ tasks: TripTaskItem[] }>(`${prefix}/tasks`, "")
      .then((data) => {
        if (!active) return;
        applyTasks(data.tasks);
        setError("");
      })
      .catch((e) => {
        if (!active) return;
        const isOfflineError =
          (e instanceof RequestError &&
            (e.code === "NETWORK_ERROR" || e.code === "REQUEST_TIMEOUT")) ||
          (typeof navigator !== "undefined" && !navigator.onLine);
        if (isOfflineError && initialTasks && initialTasks.length > 0) {
          applyTasks(initialTasks);
          setOfflineHint("离线模式：当前显示已缓存的任务快照。");
          setError("");
          return;
        }
        setError((e as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [prefix, applyTasks, initialTasks, workspace?.sharedState?.lastUpdatedAt]);

  async function addTask(titleText: string) {
    const trimmed = titleText.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await request<{ task: TripTaskItem; tasks: TripTaskItem[] }>(
        `${prefix}/tasks`,
        "",
        {
          method: "POST",
          body: JSON.stringify({
            title: trimmed,
            ownerMemberId: member.memberId,
          }),
        },
      );
      applyTasks(data.tasks);
      setNewTitle("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await addTask(newTitle);
  }

  async function toggleDone(task: TripTaskItem) {
    if (busy) return;
    setBusy(true);
    setError("");
    setOfflineHint("");
    const nextStatus = task.status === "done" ? "todo" : "done";
    try {
      const data = await request<{ task: TripTaskItem; tasks: TripTaskItem[] }>(
        `${prefix}/tasks/${encodeURIComponent(task.id)}`,
        "",
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      applyTasks(data.tasks);
    } catch (e) {
      const isNetworkIssue =
        (e instanceof RequestError &&
          (e.code === "NETWORK_ERROR" || e.code === "REQUEST_TIMEOUT")) ||
        (typeof navigator !== "undefined" && !navigator.onLine);
      if (isNetworkIssue) {
        const optimistic = tasks.map((item) =>
          item.id === task.id ? { ...item, status: nextStatus } : item,
        ) as TripTaskItem[];
        applyTasks(optimistic);
        const queued = await enqueueOfflineMutation(tripId, {
          id: createClientId(),
          kind: "task_toggle",
          payload: { taskId: task.id, status: nextStatus },
          createdAt: new Date().toISOString(),
        });
        setOfflineHint(
          queued
            ? "已离线暂存任务状态，联网后将自动同步。"
            : "当前离线，状态仅在本地生效。",
        );
        return;
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleClaim(task: TripTaskItem) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const ownerMemberId =
        task.ownerMemberId === member.memberId ? null : member.memberId;
      const data = await request<{ task: TripTaskItem; tasks: TripTaskItem[] }>(
        `${prefix}/tasks/${encodeURIComponent(task.id)}`,
        "",
        {
          method: "PATCH",
          body: JSON.stringify({ ownerMemberId }),
        },
      );
      applyTasks(data.tasks);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function removeTask(task: TripTaskItem) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await request<{ deletedTaskId: string; tasks: TripTaskItem[] }>(
        `${prefix}/tasks/${encodeURIComponent(task.id)}`,
        "",
        { method: "DELETE" },
      );
      applyTasks(data.tasks);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const visibleTasks = tasks.filter(
    (t) => !mine || t.ownerMemberId === member.memberId || t.ownerMemberId === null,
  );
  const doneCount = tasks.filter((t) => t.status === "done").length;

  return (
    <div className="task-board-wrap">
      <div className="task-board-head">
        <h3>出发前分工</h3>
        <span className="pill-badge tabular-nums">
          已完成 {doneCount} / {tasks.length}
        </span>
      </div>

      {offlineHint && (
        <p role="status" className="hint">
          {offlineHint}
        </p>
      )}

      {error && (
        <p role="alert" className="feedback error">
          {error}
        </p>
      )}

      {loading ? (
        <p className="muted">正在加载分工清单…</p>
      ) : visibleTasks.length === 0 ? (
        <p className="muted">暂无分工任务，点下方快捷添加或自定义一项吧。</p>
      ) : (
        <ul className="task-board-list">
          {visibleTasks.map((task) => {
            const isDone = task.status === "done";
            const isMine = task.ownerMemberId === member.memberId;
            const canDelete =
              member.role === "organizer" ||
              task.ownerMemberId === null ||
              isMine;
            return (
              <li
                key={task.id}
                className={`task-board-item ${isDone ? "is-done" : ""}`}
              >
                <button
                  type="button"
                  className={`task-check-btn ${isDone ? "checked" : ""}`}
                  disabled={busy}
                  onClick={() => void toggleDone(task)}
                  aria-label={isDone ? `标记「${task.title}」为未完成` : `标记「${task.title}」为已完成`}
                >
                  {isDone && <IconCheck size={12} />}
                </button>
                <div className="task-item-body">
                  <span className="task-item-title">{task.title}</span>
                  <small className="task-item-meta">
                    {memberName(task.ownerMemberId)} · {dateTime(task.dueAt)}
                  </small>
                </div>
                <div className="task-item-actions">
                  <button
                    type="button"
                    className="mini-action-btn"
                    disabled={busy}
                    onClick={() => void toggleClaim(task)}
                  >
                    {isMine ? "释放" : "认领"}
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      className="mini-action-btn"
                      disabled={busy}
                      onClick={() => void removeTask(task)}
                      aria-label={`删除任务「${task.title}」`}
                    >
                      <IconTrash size={12} />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="task-preset-chips">
        {PRESET_TASKS.map((preset) => (
          <button
            key={preset}
            type="button"
            className="task-preset-chip"
            disabled={busy}
            onClick={() => void addTask(preset)}
          >
            <IconPlus size={11} />
            <span>{preset}</span>
          </button>
        ))}
      </div>

      <form className="task-add-form" onSubmit={(e) => void handleSubmit(e)}>
        <input
          type="text"
          value={newTitle}
          disabled={busy}
          maxLength={120}
          placeholder="新增行前事项，如：提前预约海鲜餐厅"
          onChange={(e) => setNewTitle(e.target.value)}
        />
        <button type="submit" className="mini-action-btn primary" disabled={busy || !newTitle.trim()}>
          添加
        </button>
      </form>
    </div>
  );
}
