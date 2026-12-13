import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/brand-mark";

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
  navItems,
  secondaryItems,
  sidebarFooter,
  headerActions,
  headerActionsPlacement = "stage",
  secondaryItemsPlacement = "header",
  footerText,
  footerNote,
  children,
}: AppShellProps) {
  const secondaryNavigation =
    secondaryItems && secondaryItems.length > 0 ? (
      <nav
        className={
          secondaryItemsPlacement === "stage"
            ? "tool-nav stage-tool-nav"
            : "tool-nav"
        }
        aria-label="协作工具"
      >
        {secondaryItems.map((item) => (
          <Link
            key={item.id}
            href={item.href}
            className={item.active ? "tool-link active" : "tool-link"}
            aria-current={item.active ? "page" : undefined}
          >
            <span className="tool-link-icon">{item.icon}</span>
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>
    ) : null;

  return (
    <div className="coastal-shell">
      <header className="coastal-header">
        <div className="coastal-header-inner">
          <div className="header-brand-group">
            <Link href="/" className="brand">
              <BrandMark />
              <span>
                周末共创<small>让每个人，都在计划里</small>
              </span>
            </Link>
            <span className="header-mode-pill">{modeBadge}</span>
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
                <span className="stepper-icon">{item.icon}</span>
                <span className="stepper-label">{item.label}</span>
              </Link>
            ))}
          </nav>

          {secondaryItemsPlacement === "header" && secondaryNavigation}
          {headerActionsPlacement === "header" && headerActions && (
            <div className="header-primary-actions">{headerActions}</div>
          )}
        </div>
      </header>

      {sidebarFooter && (
        <div className="identity-ribbon">
          <div className="identity-ribbon-inner">{sidebarFooter}</div>
        </div>
      )}

      <div className="coastal-stage">
        <div className="stage-hero-header">
          <div className="stage-heading">
            <h1>{title}</h1>
            <p className="stage-subtitle">{subtitle}</p>
          </div>
          {(secondaryItemsPlacement === "stage" ||
            headerActionsPlacement === "stage") && (
            <div className="stage-actions">
              {secondaryItemsPlacement === "stage" && secondaryNavigation}
              {headerActionsPlacement === "stage" && headerActions}
            </div>
          )}
        </div>

        <main className="stage-content">{children}</main>

        <footer className="stage-footer">
          <span>{footerText}</span>
          <span>{footerNote}</span>
        </footer>
      </div>
    </div>
  );
}
