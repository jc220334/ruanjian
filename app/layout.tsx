import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme-provider";

import "./globals.css";

export const metadata: Metadata = {
  title: "漫游志 · 周末共创 | 高颜值交互式旅行规划助手",
  description:
    "杂志级视觉美感、空间地理感知与生成式交互编排的现代 Web 旅行规划与多人协作助手。",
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
