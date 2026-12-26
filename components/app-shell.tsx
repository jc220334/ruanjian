import Link from "next/link";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader, type TripNavTabKey } from "@/components/site-header";
import {
  IconCalendar,
  IconChevronDown,
  IconShare,
  IconWallet,
} from "@/components/ui-icons";

export type NavItem = {
  id: string;
  label: string;
  href: string;
  icon: ReactNode;
  active?: boolean;
  stepIndex?: number;
};

type AppShellProps = {
  modeBadge?: string;
  title: string;
  subtitle: string;
  tripId?: string;
  tripTitle?: string;
  destinationName?: string;
  activeTripTab?: TripNavTabKey;
  hideTripTabs?: boolean;
  navItems: NavItem[];
  secondaryItems?: NavItem[];
  sidebarFooter?: ReactNode;
  headerActions?: ReactNode;
  headerActionsPlacement?: "header" | "stage";
  secondaryItemsPlacement?: "header" | "stage";
  hideStageHeader?: boolean;
  footerText: string;
  footerNote: string;
  children: ReactNode;
};

export function AppShell({
  title,
  subtitle,
  tripId,
  tripTitle,
  destinationName,
  activeTripTab = "collab",
  hideTripTabs = false,
  navItems,
  secondaryItems,
  sidebarFooter,
  headerActions,
  hideStageHeader = false,
  footerText,
  footerNote,
  children,
}: AppShellProps) {
  const showCollabSubflow = Boolean(
    tripId &&
      !hideTripTabs &&
      (navItems.length > 0 || (secondaryItems && secondaryItems.length > 0)),
  );
  const showUnifiedRibbon = Boolean(
    !hideTripTabs && (showCollabSubflow || sidebarFooter),
  );
  const hasActiveSecondary = Boolean(
    secondaryItems?.some((item) => item.active),
  );

  return (
    <div className="coastal-shell">
      {/* 协作流程页仅保留单一紧凑步骤条，不再与 SiteHeader 的 5 标签栏双重叠加 */}
      <SiteHeader
        hideTripTabs={hideTripTabs || !tripId || showCollabSubflow}
        tripNav={
          tripId
            ? {
                tripId,
                tripTitle: tripTitle ?? title,
                destinationName,
                collaborativeTripId: tripId,
                activeTab: activeTripTab,
                actions: headerActions,
              }
            : undefined
        }
      />

      <div className="coastal-stage">
        {showUnifiedRibbon && (
          <div className="collab-unified-wrap">
            <div className="collab-unified-bar">
              {showCollabSubflow && (
                <div className="collab-unified-left">
                  <nav className="collab-subflow-steps" aria-label="协作步骤">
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
                        <span>{item.label}</span>
                      </Link>
                    ))}
                  </nav>

                  {tripId && (
                    <details
                      className="collab-dropdown-menu"
                      data-focus-hide="participant"
                    >
                      <summary
                        className={
                          hasActiveSecondary
                            ? "collab-dropdown-trigger active"
                            : "collab-dropdown-trigger"
                        }
                      >
                        <span>工具与更多</span>
                        <IconChevronDown size={14} />
                      </summary>
                      <div
                        className="collab-dropdown-panel"
                        role="menu"
                        aria-label="旅行工具与次级入口"
                      >
                        {secondaryItems && secondaryItems.length > 0 && (
                          <div className="collab-dropdown-group">
                            {secondaryItems.map((item) => (
                              <Link
                                key={item.id}
                                href={item.href}
                                className={
                                  item.active
                                    ? "collab-dropdown-item active"
                                    : "collab-dropdown-item"
                                }
                                role="menuitem"
                                aria-current={item.active ? "page" : undefined}
                              >
                                {item.icon}
                                <span>{item.label}</span>
                              </Link>
                            ))}
                          </div>
                        )}
                        <div className="collab-dropdown-divider" />
                        <div className="collab-dropdown-group">
                          <Link
                            href={`/trips/${encodeURIComponent(tripId)}/plan?tab=ledger#cost-ledger`}
                            className="collab-dropdown-item"
                            role="menuitem"
                          >
                            <IconWallet size={14} />
                            <span>共享账本</span>
                          </Link>
                          <Link
                            href={`/share/${encodeURIComponent(tripId)}`}
                            className="collab-dropdown-item"
                            role="menuitem"
                          >
                            <IconShare size={14} />
                            <span>分享游记</span>
                          </Link>
                          <Link
                            href={`/trip/${encodeURIComponent(tripId)}`}
                            className="collab-dropdown-item"
                            role="menuitem"
                          >
                            <IconCalendar size={14} />
                            <span>地图工作台</span>
                          </Link>
                        </div>
                      </div>
                    </details>
                  )}
                </div>
              )}

              <div className="collab-unified-right">
                {headerActions && !hideTripTabs && showCollabSubflow && (
                  <div className="collab-header-action">{headerActions}</div>
                )}
                {sidebarFooter && (
                  <div className="collab-unified-identity">{sidebarFooter}</div>
                )}
              </div>
            </div>
          </div>
        )}

        {!hideStageHeader && (
          <div className="stage-hero-header">
            <div className="stage-heading">
              <h1>{title}</h1>
              <p className="stage-subtitle">{subtitle}</p>
            </div>
            {headerActions && hideTripTabs && (
              <div className="stage-actions">{headerActions}</div>
            )}
          </div>
        )}

        <main className="stage-content">{children}</main>

        <SiteFooter left={footerText} right={footerNote} />
      </div>
    </div>
  );
}
