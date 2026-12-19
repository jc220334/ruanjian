import Link from "next/link";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader, type TripNavTabKey } from "@/components/site-header";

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
    tripId && !hideTripTabs && (navItems.length > 0 || (secondaryItems && secondaryItems.length > 0)),
  );
  const showUnifiedRibbon = Boolean(!hideTripTabs && (showCollabSubflow || sidebarFooter));

  return (
    <div className="coastal-shell">
      <SiteHeader
        hideTripTabs={hideTripTabs || !tripId}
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

                  {secondaryItems && secondaryItems.length > 0 && (
                    <>
                      <span className="collab-bar-divider" aria-hidden="true" />
                      <nav className="collab-subflow-tools" aria-label="协作工具">
                        {secondaryItems.map((item) => (
                          <Link
                            key={item.id}
                            href={item.href}
                            className={
                              item.active ? "stepper-link active" : "stepper-link"
                            }
                            aria-current={item.active ? "page" : undefined}
                          >
                            {item.icon}
                            <span>{item.label}</span>
                          </Link>
                        ))}
                      </nav>
                    </>
                  )}
                </div>
              )}

              {sidebarFooter && (
                <div className="collab-unified-identity">{sidebarFooter}</div>
              )}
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
