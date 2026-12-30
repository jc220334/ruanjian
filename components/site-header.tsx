"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/ui/ThemeControls";
import {
  IconCalendar,
  IconChevronDown,
  IconLogOut,
  IconMap,
  IconPlus,
  IconShare,
  IconUsers,
  IconWallet,
} from "@/components/ui-icons";

export type TripNavTabKey = "itinerary" | "map" | "collab" | "ledger" | "share";

export interface TripNavConfig {
  tripId: string;
  tripTitle?: string;
  destinationName?: string;
  collaborativeTripId?: string;
  activeTab: TripNavTabKey;
  actions?: ReactNode;
}

type SessionUser = {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
  maskedContact?: string | null;
};

export function SiteHeader({
  tripNav,
  hideTripTabs = false,
}: {
  tripNav?: TripNavConfig;
  hideTripTabs?: boolean;
}) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const isHome = pathname === "/";
  const isAuth = pathname === "/auth" || pathname.startsWith("/auth/");

  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!active) return;
        const nextUser = payload?.data?.user as SessionUser | null | undefined;
        setSessionUser(nextUser && nextUser.id ? nextUser : null);
        setAvatarFailed(false);
      })
      .catch(() => {
        if (active) setSessionUser(null);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch("/api/auth/session", { method: "DELETE" });
    } catch {
      // Clear client state even if network glitches
    } finally {
      setSessionUser(null);
      setMenuOpen(false);
      setSigningOut(false);
      router.refresh();
    }
  }

  const showSecondLayer = Boolean(tripNav && !hideTripTabs);

  const tabs: Array<{
    key: TripNavTabKey;
    label: ReactNode;
    href: string;
    icon: ReactNode;
  }> = tripNav
    ? (() => {
        const encodedId = encodeURIComponent(tripNav.tripId);
        const collabId = tripNav.collaborativeTripId
          ? encodeURIComponent(tripNav.collaborativeTripId)
          : null;
        const destParam = tripNav.destinationName
          ? `&destination=${encodeURIComponent(tripNav.destinationName)}`
          : "";

        return [
          {
            key: "itinerary",
            label: "行程",
            href: `/trip/${encodedId}`,
            icon: <IconCalendar size={14} />,
          },
          {
            key: "map",
            label: "地图",
            href: collabId
              ? `/trips/${collabId}/map`
              : `/trip/${encodedId}?focus=map`,
            icon: <IconMap size={14} />,
          },
          {
            key: "collab",
            label: (
              <>
                同伴<span className="hide-sm">与共识</span>
              </>
            ),
            href: collabId
              ? `/trips/${collabId}/collaborate`
              : `/trips/new?template=${encodedId}${destParam}`,
            icon: <IconUsers size={14} />,
          },
          {
            key: "ledger",
            label: "账本",
            href: collabId
              ? `/trips/${collabId}/plan?tab=ledger#cost-ledger`
              : `/share/${encodedId}#budget-overview`,
            icon: <IconWallet size={14} />,
          },
          {
            key: "share",
            label: "分享",
            href: `/share/${encodedId}`,
            icon: <IconShare size={14} />,
          },
        ];
      })()
    : [];

  const userInitial = sessionUser?.displayName?.trim().slice(0, 1).toUpperCase() || "旅";

  return (
    <header className="site-header">
      <div className="site-header-primary">
        <Link href="/" className="brand" aria-label="漫游志首页">
          <BrandMark />
          <span>漫游志</span>
        </Link>

        <nav className="site-nav-links" aria-label="全站导航">
          <Link
            href="/"
            className={isHome ? "site-nav-link active" : "site-nav-link"}
          >
            发现
          </Link>
          <Link href="/#my-trips" className="site-nav-link">
            我的行程
          </Link>
        </nav>

        <div className="site-header-actions">
          {sessionUser ? (
            <div className="site-user-menu-root" ref={menuRef}>
              <button
                type="button"
                className="site-user-trigger"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
              >
                {sessionUser.avatarUrl && !avatarFailed ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={sessionUser.avatarUrl}
                    alt=""
                    className="site-user-avatar"
                    onError={() => setAvatarFailed(true)}
                  />
                ) : (
                  <span className="site-user-avatar" aria-hidden="true">
                    {userInitial}
                  </span>
                )}
                <span className="site-user-name hide-sm">
                  {sessionUser.displayName}
                </span>
                <IconChevronDown size={13} className="site-user-chevron" />
              </button>

              {menuOpen && (
                <div className="site-user-dropdown" role="menu">
                  <div className="site-user-dropdown-head">
                    <div className="site-user-dropdown-name">
                      {sessionUser.displayName}
                    </div>
                    {sessionUser.maskedContact && (
                      <div className="site-user-dropdown-contact">
                        {sessionUser.maskedContact}
                      </div>
                    )}
                  </div>
                  <Link
                    href="/#my-trips"
                    role="menuitem"
                    className="site-user-dropdown-item"
                    onClick={() => setMenuOpen(false)}
                  >
                    <IconCalendar size={14} />
                    <span>我的行程</span>
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={signingOut}
                    className="site-user-dropdown-item is-danger"
                    onClick={() => void handleSignOut()}
                  >
                    <IconLogOut size={14} />
                    <span>{signingOut ? "正在退出…" : "退出登录"}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Link
              href="/auth"
              className={isAuth ? "site-nav-link active" : "site-nav-link"}
              aria-current={isAuth ? "page" : undefined}
            >
              登录
            </Link>
          )}
          <Link href="/trips/new" className="button primary site-new-btn">
            <IconPlus size={14} />
            <span>新建旅行</span>
          </Link>
          <ThemeToggle compact />
        </div>
      </div>

      {showSecondLayer && tripNav && (
        <div className="trip-subnav">
          <div className="trip-subnav-inner">
            {tripNav.tripTitle && (
              <div className="trip-subnav-title" title={tripNav.tripTitle}>
                <span>{tripNav.tripTitle}</span>
              </div>
            )}

            <nav className="trip-subnav-tabs" aria-label="行程功能导航">
              {tabs.map((tab) => (
                <Link
                  key={tab.key}
                  href={tab.href}
                  className={
                    tripNav.activeTab === tab.key
                      ? "trip-subnav-tab active"
                      : "trip-subnav-tab"
                  }
                  aria-current={
                    tripNav.activeTab === tab.key ? "page" : undefined
                  }
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </Link>
              ))}
            </nav>

            {tripNav.actions && (
              <div className="trip-subnav-actions">{tripNav.actions}</div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
