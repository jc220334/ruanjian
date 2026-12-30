const { DEMO_TRIP_ID, LONG_TIMEOUT_MS } = require("../config");
const sessionStore = require("./session-store");
const { formatMoney, formatDateTime, COST_SCOPE_LABELS, TASK_STATUS_LABELS } = require("./format");

class RequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "RequestError";
    this.status = status;
    this.code = code;
  }
}

function resolveAssetUrl(url) {
  if (!url) return "";
  const s = String(url).trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s) || /^data:/i.test(s)) return s;
  const base = sessionStore.getApiBaseUrl();
  if (s.charAt(0) === "/") return `${base}${s}`;
  return `${base}/${s}`;
}

function statusFallbackMessage(status) {
  if (status === 401) return { code: "SESSION_INVALID", message: "成员身份已失效，请重新加入或用恢复码找回。" };
  if (status === 403) return { code: "FORBIDDEN", message: "当前成员无权执行该操作。" };
  if (status === 404) return { code: "NOT_FOUND", message: "找不到对应的行程或数据。" };
  if (status === 413) return { code: "PAYLOAD_TOO_LARGE", message: "上传图片过大，请减少数量或压缩后重试。" };
  if (status === 429) return { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试。" };
  if (status >= 500) return { code: "SERVER_ERROR", message: `服务暂时不可用（HTTP ${status}），请稍后重试。` };
  return { code: "REQUEST_FAILED", message: `请求失败（HTTP ${status}），请重试。` };
}

function apiRequest(options) {
  const path = options.path;
  const rawMethod = (options.method || "GET").toUpperCase();
  // 微信 wx.request 不原生支持 PATCH，自动转为后端已兼容的 PUT 别名
  const method = rawMethod === "PATCH" ? "PUT" : rawMethod;
  const tripId = options.tripId || "";
  const timeout = options.timeout || LONG_TIMEOUT_MS.default;
  const baseUrl = sessionStore.getApiBaseUrl();
  const url = /^https?:\/\//i.test(path) ? path : `${baseUrl}${path}`;

  const header = Object.assign(
    {
      "Content-Type": "application/json",
      Accept: options.accept || "application/json",
      "X-Client-Platform": "wechat-miniprogram",
    },
    options.header || {},
  );

  if (rawMethod === "PATCH") {
    header["X-HTTP-Method-Override"] = "PATCH";
  }

  if (tripId && tripId === DEMO_TRIP_ID) {
    header["X-Demo-Member-Id"] = sessionStore.getDemoMemberId();
  } else if (tripId) {
    const sess = sessionStore.getTripSession(tripId);
    if (sess && sess.token) {
      header.Authorization = `Bearer ${sess.token}`;
    }
  }

  if (
    options.includeAllSessions ||
    path.indexOf("/api/trips") === 0 && (path === "/api/trips" || path.indexOf("/api/trips?") === 0) ||
    path.indexOf("/api/session") === 0 ||
    path.indexOf("/api/wechat/session") === 0
  ) {
    const mapHeader = sessionStore.buildTripSessionsHeader();
    if (mapHeader) {
      header["X-Trip-Sessions"] = mapHeader;
    }
  }

  return new Promise((resolve, reject) => {
    wx.request({
      url,
      method,
      data: options.data,
      header,
      timeout,
      success: (res) => {
        const status = res.statusCode || 0;
        const body = res.data;

        if (status >= 200 && status < 300) {
          const payload =
            body && typeof body === "object" && Object.prototype.hasOwnProperty.call(body, "data")
              ? body.data
              : body;
          const targetTripId = tripId || (payload && payload.tripId) || "";
          if (payload && payload.sessionToken && targetTripId) {
            sessionStore.saveTripSession(targetTripId, {
              token: payload.sessionToken,
              expiresAt: payload.sessionExpiresAt || null,
              memberId:
                (payload.member && payload.member.memberId) ||
                payload.memberId ||
                null,
              memberName:
                (payload.member && payload.member.name) ||
                payload.memberName ||
                null,
              role:
                (payload.member && payload.member.role) ||
                (path === "/api/trips" && method === "POST" ? "organizer" : null),
            });
          }
          resolve(payload);
          return;
        }

        const errObj = body && body.error ? body.error : null;
        const fallback = statusFallbackMessage(status);
        reject(
          new RequestError(
            status,
            (errObj && errObj.code) || fallback.code,
            (errObj && errObj.message) || fallback.message,
          ),
        );
      },
      fail: (err) => {
        const msg = (err && err.errMsg) || "";
        if (/timeout/i.test(msg)) {
          reject(
            new RequestError(
              0,
              "REQUEST_TIMEOUT",
              `请求超时（超过 ${Math.round(timeout / 1000)} 秒），请稍后重试。`,
            ),
          );
          return;
        }
        reject(
          new RequestError(
            0,
            "NETWORK_ERROR",
            "无法连接后端服务。请在「行程 → 环境设置」检查后端地址，并在开发者工具开启「不校验合法域名」。",
          ),
        );
      },
    });
  });
}

function guessMimeType(filePath) {
  const lower = String(filePath || "").toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

function chooseAndEncodeImages(maxCount) {
  const limit = maxCount || 3;
  return new Promise((resolve, reject) => {
    wx.chooseMedia({
      count: limit,
      mediaType: ["image"],
      sourceType: ["album", "camera"],
      sizeType: ["compressed"],
      success: (res) => {
        const files = (res && res.tempFiles) || [];
        if (!files.length) {
          resolve([]);
          return;
        }
        const fs = wx.getFileSystemManager();
        const tasks = files.map(
          (file, idx) =>
            new Promise((resFile, rejFile) => {
              const filePath = file.tempFilePath;
              const mimeType = guessMimeType(filePath);
              fs.readFile({
                filePath,
                encoding: "base64",
                success: (readRes) => {
                  resFile({
                    sourceId: `mp-img-${Date.now()}-${idx}`,
                    mimeType,
                    dataUrl: `data:${mimeType};base64,${readRes.data}`,
                    fileName: `image-${idx + 1}.${mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg"}`,
                    tempFilePath: filePath,
                  });
                },
                fail: rejFile,
              });
            }),
        );
        Promise.all(tasks).then(resolve).catch(reject);
      },
      fail: (err) => {
        if (err && /cancel/i.test(err.errMsg || "")) {
          resolve([]);
          return;
        }
        reject(new Error("选择图片失败，请重试"));
      },
    });
  });
}

function buildWechatBroadcastText(finalPlan, workspace, tasks, ledger) {
  if (!finalPlan) return "";
  const lines = [];
  lines.push(`【${finalPlan.title}】v${finalPlan.version}`);
  if (workspace && workspace.trip) {
    lines.push(
      `时间：${formatDateTime(workspace.trip.startAt)} — ${formatDateTime(workspace.trip.endAt)}`,
    );
    lines.push(`出发地：${workspace.trip.origin}`);
  }
  lines.push("");
  lines.push("共同主干行程：");
  (finalPlan.sharedSegments || []).forEach((seg, idx) => {
    lines.push(`${idx + 1}. ${formatDateTime(seg.startAt)} ${seg.title}${seg.location ? `（${seg.location}）` : ""}`);
  });
  if (finalPlan.branches && finalPlan.branches.length > 0) {
    lines.push("");
    lines.push("个人/小分队分支：");
    finalPlan.branches.forEach((b) => {
      const label = b.title || b.label || "分支安排";
      const detail = b.detail || b.summary || "";
      lines.push(`- ${label}${detail ? `：${detail}` : ""}`);
    });
  }
  if (tasks && tasks.length > 0) {
    lines.push("");
    lines.push("任务分工：");
    tasks.slice(0, 8).forEach((t) => {
      lines.push(`- [${TASK_STATUS_LABELS[t.status] || t.status}] ${t.title}`);
    });
  }
  if (ledger && typeof ledger.teamTotalCents === "number") {
    lines.push("");
    lines.push(
      `当前账本总计：${formatMoney(ledger.teamTotalCents)}（${COST_SCOPE_LABELS.shared}为主）`,
    );
  }
  return lines.join("\n");
}

module.exports = {
  RequestError,
  resolveAssetUrl,
  apiRequest,
  chooseAndEncodeImages,
  buildWechatBroadcastText,
};
