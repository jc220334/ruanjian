import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/ui/ThemeControls";
import { IconEye, IconMap } from "@/components/ui-icons";

export type NavItem = {
  id: string;
  label: string;
  href: string;
  icon: ReactNode;
  active?: boolean;
  stepIndex?: number;
};

type AppShellProps = {
  modeBadge: string;
  title: string;
  subtitle: string;
  tripId?: string;
  navItems: NavItem[];
  secondaryItems?: NavItem[];
  sidebarFooter?: ReactNode;
  headerActions?: ReactNode;
  headerActionsPlacement?: "header" | "stage";
  secondaryItemsPlacement?: "header" | "stage";
  footerText: string;
  footerNote: string;
  children: ReactNode;
};

export function AppShell({
  modeBadge,
  title,
  subtitle,
  tripId,
  navItems,
  secondaryItems,
  sidebarFooter,
  headerActions,
  headerActionsPlacement = "stage",
  footerText,
  footerNote,
  children,
}: AppShellProps) {
  const showFloatingDock = Boolean(
    tripId && secondaryItems && secondaryItems.length > 0,
  );

  return (
    <div className="coastal-shell">
      {/* 顶部渐变防护层 + 高不透明圆角悬浮胶囊导航，彻底杜绝滚动或首屏文字透底重叠 */}
      <header className="coastal-header">
        <div className="coastal-header-pill">
          <div className="header-brand-group">
            <Link href="/" className="brand">
              <BrandMark />
              <span>
                漫游志<small>周末共创</small>
              </span>
            </Link>
            <span className="header-mode-pill">
              <span className="postcard-status-dot" aria-hidden="true" />
              {modeBadge}
            </span>
          </div>

          <nav className="stepper-nav" aria-label="旅行规划步骤">
            {navItems.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                className={
                  item.active ? "stepper-link active" : "stepper-link"
                }
                aria-current={item.active ? "step" : undefined}
              >
                {typeof item.stepIndex === "number" && (
                  <span className="stepper-num">{item.stepIndex}</span>
                )}
                <span className="stepper-label">{item.label}</span>
              </Link>
            ))}
          </nav>

          <div className="header-primary-actions">
            {tripId && (
              <Link
                href={`/trip/${encodeURIComponent(tripId)}`}
                className="glass-pill-btn"
                title="打开空间地图工作台"
              >
                <IconMap size={14} />
                <span className="hide-sm">空间工作台</span>
              </Link>
            )}
            {headerActionsPlacement === "header" && headerActions}
            <ThemeToggle compact />
          </div>
        </div>
      </header>

      <div className="coastal-stage">
        {sidebarFooter && (
          <div className="identity-ribbon-wrap">
            <div className="identity-ribbon-pill">{sidebarFooter}</div>
          </div>
        )}

        <div className="stage-hero-header">
          <div className="stage-heading">
            <h1>{title}</h1>
            <p className="stage-subtitle">{subtitle}</p>
          </div>
          {headerActionsPlacement === "stage" && headerActions && (
            <div className="stage-actions">{headerActions}</div>
          )}
        </div>

        <main className="stage-content">{children}</main>

        <footer className="stage-footer">
          <span>{footerText}</span>
          <span>{footerNote}</span>
        </footer>
      </div>

      {/* 底部悬浮协作工具胶囊坞（参考旅行手账悬浮坞设计） */}
      {showFloatingDock && (
        <div className="floating-tool-dock-wrap">
          <nav className="floating-tool-dock" aria-label="协作扩展工具">
            {secondaryItems?.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                className={item.active ? "dock-item active" : "dock-item"}
                aria-current={item.active ? "page" : undefined}
              >
                {item.icon}
                <span>{item.label}</span>
              </Link>
            ))}
            {tripId && (
              <>
                <Link
                  href={`/trip/${encodeURIComponent(tripId)}`}
                  className="dock-item"
                >
                  <IconMap size={15} />
                  <span>地图画布</span>
                </Link>
                <Link
                  href={`/share/${encodeURIComponent(tripId)}`}
                  className="dock-item accent"
                >
                  <IconEye size={15} />
                  <span>杂志游记</span>
                </Link>
              </>
            )}
          </nav>
        </div>
      )}
    </div>
  );
}
