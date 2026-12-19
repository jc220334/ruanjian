import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme-provider";

import "./globals.css";

export const metadata: Metadata = {
  title: "漫游志 · 周末和朋友一起出发",
  description:
    "看实景、看地图、问 AI 随手调路线，和同伴把周末的吃住行一次定好。",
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
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
