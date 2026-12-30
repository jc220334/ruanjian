function parseQueryString(query) {
  const out = {};
  if (!query) return out;
  const clean = String(query).replace(/^\?/, "");
  clean.split("&").forEach((pair) => {
    if (!pair) return;
    const eq = pair.indexOf("=");
    if (eq <= 0) return;
    const key = decodeURIComponent(pair.slice(0, eq).trim());
    const val = decodeURIComponent(pair.slice(eq + 1).trim());
    if (key) out[key] = val;
  });
  return out;
}

/**
 * 解析邀请输入：支持 Web 链接、小程序路径、以及小程序码 scene（t=<tripId>&k=<shareToken>）
 */
function parseInviteInput(raw) {
  const input = String(raw || "").trim();
  if (!input) return null;

  // 小程序码 scene 参数
  if (/(^|[?&])t=[^&\s]+/.test(input) && /[?&]k=[^&\s]+/.test(input)) {
    const q = parseQueryString(input.replace(/^[^?]*\?/, ""));
    if (q.t && q.k) {
      return { tripId: q.t, shareToken: q.k };
    }
  }

  // Web URL: https://.../trips/<tripId>/join?token=<shareToken>
  const webMatch = /\/trips\/([^/?#\s]+)\/join(?:\?([^\s#]+))?/i.exec(input);
  if (webMatch) {
    const tripId = decodeURIComponent(webMatch[1]);
    const q = parseQueryString(webMatch[2] || "");
    const shareToken = q.token || q.shareToken || "";
    if (tripId && shareToken) {
      return { tripId, shareToken };
    }
    return { tripId, shareToken: "" };
  }

  // Mini Program path: pages/trip-join/index?tripId=...&token=...
  const mpMatch = /trip-join\/index\?([^\s#]+)/i.exec(input);
  if (mpMatch) {
    const q = parseQueryString(mpMatch[1]);
    if (q.tripId) {
      return { tripId: q.tripId, shareToken: q.token || q.shareToken || "" };
    }
  }

  // 裸 tripId|token 或 tripId:token
  const pairMatch = /^([a-zA-Z0-9_-]{6,64})[|:,\s]+([a-zA-Z0-9_-]{6,128})$/.exec(input);
  if (pairMatch) {
    return { tripId: pairMatch[1], shareToken: pairMatch[2] };
  }

  return null;
}

module.exports = {
  parseQueryString,
  parseInviteInput,
};
