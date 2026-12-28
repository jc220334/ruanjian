import type { Metadata } from "next";
import { Noto_Sans_SC, Noto_Serif_SC, Plus_Jakarta_Sans } from "next/font/google";
import Script from "next/script";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { TripGuideAssistant } from "@/components/assistant/TripGuideAssistant";

import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plus-jakarta-sans",
  display: "swap",
});

const notoSansSC = Noto_Sans_SC({
  subsets: ["latin"],
  variable: "--font-noto-sans-sc",
  display: "swap",
});

const notoSerifSC = Noto_Serif_SC({
  subsets: ["latin"],
  variable: "--font-noto-serif-sc",
  display: "swap",
});

export const metadata: Metadata = {
  title: "漫游志 · 多人协作周末旅行规划",
  description:
    "看实景、看地图、用 AI 随手调路线，和同伴高效协调吃住行与费用分摊。",
};

const THEME_INIT_SCRIPT = `
(function(){
  try {
    var t = localStorage.getItem("wander-journal:theme");
    if (t !== "dark" && t !== "light") {
      t = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    var a = localStorage.getItem("wander-journal:accent");
    if (a !== "sand" && a !== "maple" && a !== "cobalt" && a !== "aurora") {
      a = "cobalt";
    }
    document.documentElement.dataset.theme = t;
    document.documentElement.dataset.accent = a;
  } catch (e) {}
})();
`;

type RootLayoutProps = Readonly<{
  children: ReactNode;
}>;

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html
      lang="zh-CN"
      className={`${plusJakartaSans.variable} ${notoSansSC.variable} ${notoSerifSC.variable}`}
      suppressHydrationWarning
    >
      <body>
        <Script id="theme-init" strategy="afterInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
        <ThemeProvider>
          {children}
          <TripGuideAssistant />
        </ThemeProvider>
      </body>
    </html>
  );
}
