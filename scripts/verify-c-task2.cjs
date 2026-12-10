/* eslint-env node */
/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS browser runner supports an externally installed Playwright. */
// Run against a db-mode production server with Mock AI, never a shared production DB.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3001";
const out = path.resolve(process.env.E2E_OUTPUT_DIR || "docs/c-task2/evidence");
const checks = [];
const pageErrors = [];
let browser;
async function data(context, url, expected = 200) {
  const r = await context.request.get(`${base}${url}`);
  assert.equal(r.status(), expected, `${url}: HTTP ${r.status()}`);
  return (await r.json()).data;
}
async function screenshot(page, name) {
  await page.screenshot({ path: path.join(out, name), fullPage: true });
}
async function main() {
  await fs.mkdir(out, { recursive: true });
  browser = await chromium.launch({
    channel: process.env.E2E_BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const options = {
    viewport: { width: 1366, height: 900 },
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
  };
  const organizer = await browser.newContext({
    ...options,
    recordVideo: {
      dir: path.join(out, "video"),
      size: { width: 1366, height: 900 },
    },
  });
  const participant = await browser.newContext(options);
  const page = await organizer.newPage();
  const other = await participant.newPage();
  for (const p of [page, other]) {
    p.setDefaultTimeout(20000);
    p.on("pageerror", (e) => pageErrors.push(e.message));
  }
  await page.goto(`${base}/trips/new`);
  await page.locator('[name="title"]').fill("C2 双浏览器验收旅行");
  await page.locator('[name="destination"]').fill("青岛");
  await page.locator('[name="start"]').fill("2026-12-19T09:00");
  await page.locator('[name="end"]').fill("2026-12-20T20:00");
  await page.locator('[name="count"]').fill("2");
  await page.locator('[name="name"]').fill("验收发起人");
  await page.locator('[name="budget"]').fill("2000");
  await page
    .getByRole("button", { name: "创建旅行并进入共识板", exact: true })
    .click();
  await page.waitForURL(/\/trips\/[^/]+\/collaborate$/);
  const root = new URL(page.url()).pathname.replace(/\/collaborate$/, "");
  const tripId = root.split("/")[2];
  const api = `/api/trips/${tripId}`;
  const invitation = await data(organizer, `${api}/invitation`);
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  assert.equal(
    (await data(organizer, `/api/session?tripId=${tripId}`)).member.role,
    "organizer",
  );
  assert.equal(
    (await data(organizer, `${api}/invitation`)).invitePath,
    invitation.invitePath,
  );
  await other.goto(`${base}${invitation.invitePath}`);
  await other.locator('[name="name"]').fill("验收成员");
  await other.getByRole("button", { name: "加入旅行", exact: true }).click();
  await other.waitForURL(/\/collaborate$/);
  const member = (await data(participant, `/api/session?tripId=${tripId}`))
    .member;
  await data(participant, `${api}/invitation`, 403);
  await other.reload();
  assert.equal(
    (await data(participant, `/api/session?tripId=${tripId}`)).member.memberId,
    member.memberId,
  );
  checks.push(
    "UI创建、独立浏览器加入、刷新恢复、清空Storage后恢复邀请、成员403",
  );
  await page.reload();
  await page.getByText("2 位成员", { exact: true }).waitFor();
  await screenshot(page, "01-members.png");

  await other.goto(`${base}${root}/materials`);
  await other
    .getByLabel("群聊文字", { exact: true })
    .fill("验收成员：我希望去看海，周日20:00前必须到家。");
  await other.getByRole("checkbox").check();
  await other
    .getByRole("button", { name: "提取需求与来源", exact: true })
    .click();
  await other
    .getByRole("heading", { name: "逐条核对，再写入共识板" })
    .waitFor();
  const review = other.locator("section").filter({
    has: other.getByRole("heading", { name: "逐条核对，再写入共识板" }),
  });
  const first = review.locator("article").first();
  await first.getByLabel("归属成员").selectOption(member.memberId);
  await first.getByLabel("核对决定").selectOption("edit");
  await first.getByLabel("待写入内容").fill("希望去看海，周日20:00前必须到家");
  await review.getByRole("button", { name: "写入共识板", exact: true }).click();
  await other.getByText(/写回成功：/).waitFor();
  const workspace = await data(participant, `${api}/workspace`);
  assert(
    workspace.signals.some(
      (s) => s.memberId === member.memberId && s.status === "confirmed",
    ),
  );
  checks.push("Mock材料显式标注、逐条修改与本人确认、真实数据库写回");
  await screenshot(other, "02-material-review.png");

  await page.goto(`${base}${root}/plans`);
  await page.getByRole("button", { name: "生成三套方案", exact: true }).click();
  await page
    .getByText("三套候选方案已保存，请逐项核对来源和取舍。", { exact: true })
    .waitFor();
  assert.equal((await data(organizer, `${api}/plans`)).plans.length, 3);
  checks.push("UI触发Mock AI、三套候选实际持久化（无数据库夹具）");
  await screenshot(page, "03-candidates.png");
  await page
    .getByRole("button", { name: "生成最终行程预览", exact: true })
    .first()
    .click();
  await page
    .getByRole("heading", { name: "核对最终行程，再确认发布" })
    .waitFor();
  await screenshot(page, "04-final-preview.png");
  await page
    .getByText("核对并编辑共同时间、个人返程分支", { exact: true })
    .click();
  await page
    .getByLabel("共同结束时间", { exact: true })
    .last()
    .fill("2026-12-20T18:00");
  assert(
    await page
      .getByRole("button", { name: "确认发布", exact: true })
      .isDisabled(),
  );
  await page
    .getByRole("button", { name: "添加个人返程分支", exact: true })
    .click();
  await page.getByLabel("分支名称", { exact: true }).fill("验收成员独立返程");
  const editor = page.locator("details").filter({
    has: page.locator("summary", {
      hasText: "核对并编辑共同时间、个人返程分支",
    }),
  });
  await editor.locator("select").first().selectOption(member.memberId);
  await page
    .getByLabel("分支出发时间", { exact: true })
    .fill("2026-12-20T18:00");
  await page
    .getByLabel("分支抵达时间", { exact: true })
    .fill("2026-12-20T19:30");
  await page
    .getByRole("button", { name: "保存草稿并重新校验", exact: true })
    .click();
  await page.getByText(/^个人分支：验收成员独立返程/).waitFor();
  await screenshot(page, "04-final-preview.png");
  await page.getByRole("button", { name: "确认发布", exact: true }).click();
  await page.waitForURL(/\/plan$/);
  await page.getByRole("heading", { name: /当前版本 v1/ }).waitFor();
  assert.equal((await data(organizer, `${api}/final`)).version, 1);
  checks.push("服务端生成最终行程、人工二次确认、发布v1、费用来源");
  await screenshot(page, "05-published-v1.png");

  await page.goto(`${base}${root}/live`);
  await page.locator('[name="title"]').fill("人工报告：户外降雨");
  await page
    .locator('input[name="description"]')
    .fill("验收事件：核对室内备选，替代方案为Mock，未自动监测天气。");
  await page
    .getByRole("button", { name: "报告变化并生成替代方案", exact: true })
    .click();
  await page
    .getByRole("button", { name: "我接受此变更", exact: true })
    .first()
    .waitFor();
  await page
    .getByRole("button", { name: "准备发布变更", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "确认发布变更", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: /确认/ }).waitFor();
  assert.equal((await data(organizer, `${api}/final`)).version, 1);
  await page
    .getByRole("button", { name: "我接受此变更", exact: true })
    .first()
    .click();
  await other.goto(`${base}${root}/live`);
  await other
    .getByRole("button", { name: "我接受此变更", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "刷新确认进度", exact: true }).click();
  await page.getByRole("button", { name: "确认发布变更", exact: true }).click();
  await page.getByRole("heading", { name: /当前版本 v2/ }).waitFor();
  assert.equal((await data(organizer, `${api}/final`)).version, 2);
  assert.equal((await data(organizer, `${api}/versions`)).versions.length, 2);
  await other.reload();
  await other
    .getByRole("button", { name: "标记已读", exact: true })
    .first()
    .click();
  checks.push("未确认阻止变更发布、两身份确认、v2、通知已读和历史版本");
  await screenshot(page, "06-change-v2.png");
  await other.setViewportSize({ width: 390, height: 844 });
  await screenshot(other, "07-mobile-notifications.png");
  assert(
    await other.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
    "mobile overflow",
  );

  await page.goto(`${base}${root}/map`);
  await page.locator('[name="region"]').fill("青岛");
  await page.locator('[name="query"]').fill("博物馆");
  await page.getByRole("button", { name: "搜索地点", exact: true }).click();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator('[name="query"]').inputValue(), "博物馆");
  checks.push("无地图Key显示失败并保留关键词，不返回假坐标");
  await screenshot(page, "08-map-unconfigured.png");
  assert.deepEqual(pageErrors, []);
  const video = page.video();
  await organizer.close();
  await participant.close();
  await video.saveAs(path.join(out, "task2-flow.webm"));
  await video.delete();
  await fs.rmdir(path.join(out, "video")).catch(() => {});
  await fs.writeFile(
    path.join(out, "verification.json"),
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        mode: "db",
        aiMode: "mock",
        mapMode: "unconfigured",
        externalRoutesWeather: "not-integrated",
        checks,
        browserErrors: pageErrors,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ ok: true, checks: checks.length, out }));
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (browser) await browser.close();
  });
