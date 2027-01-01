import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { ShareTargetReceiver } from "@/components/mobile/ShareTargetReceiver";

export const dynamic = "force-dynamic";

export default async function ShareTargetPage({
  searchParams,
}: {
  searchParams: Promise<{ title?: string; text?: string; url?: string }>;
}) {
  const params = await searchParams;
  return (
    <div className="coastal-shell">
      <SiteHeader hideTripTabs />
      <main className="coastal-stage mobile-route-main">
        <div className="stage-hero-header">
          <div className="stage-heading">
            <h1>跨应用速贴导入</h1>
            <p className="stage-subtitle">
              接收 Android 系统分享或剪贴板口令，本地脱敏后一键导入出票凭证或旅行灵感。
            </p>
          </div>
        </div>
        <div className="stage-content">
          <ShareTargetReceiver
            initialTitle={params.title ?? ""}
            initialText={params.text ?? ""}
            initialUrl={params.url ?? ""}
          />
        </div>
      </main>
      <SiteFooter left="漫游志 · Android 跨应用意图桥接" right="零爬虫 · 本地优先 PII 脱敏" />
    </div>
  );
}
