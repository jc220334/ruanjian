import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { AndroidAppCenter } from "@/components/mobile/AndroidAppCenter";

export const dynamic = "force-dynamic";

export default function MobileCenterPage() {
  return (
    <div className="coastal-shell">
      <SiteHeader hideTripTabs />
      <main className="coastal-stage mobile-route-main">
        <div className="stage-hero-header">
          <div className="stage-heading">
            <h1>Android 端侧中心</h1>
            <p className="stage-subtitle">
              查看运行环境、离线行程快照、跨应用速贴入口与外设语音播报状态。
            </p>
          </div>
        </div>
        <div className="stage-content">
          <AndroidAppCenter />
        </div>
      </main>
      <SiteFooter left="漫游志 · Android / ColorOS 协同客户端" right="Material 3 · Edge-to-Edge" />
    </div>
  );
}
