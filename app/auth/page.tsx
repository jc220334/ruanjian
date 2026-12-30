import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPageContent } from "@/components/auth/AuthModal";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "登录 · 漫游志",
  description: "登录漫游志，跨设备同步你的周末旅行行程、同伴协作与预算账本。",
};

function AuthPageFallback() {
  return (
    <main className="auth-split-layout" aria-busy="true">
      <div className="auth-showcase" />
      <div className="auth-panel-column">
        <div className="auth-panel-wrap">
          <div className="auth-card loading">正在加载登录界面…</div>
        </div>
      </div>
    </main>
  );
}

export default function AuthPage() {
  return (
    <div className="auth-page-shell">
      <SiteHeader />
      <Suspense fallback={<AuthPageFallback />}>
        <AuthPageContent />
      </Suspense>
      <SiteFooter />
    </div>
  );
}
