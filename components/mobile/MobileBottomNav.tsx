"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import {
  IconCalendar,
  IconClipboard,
  IconCompass,
  IconMap,
  IconPlus,
  IconShare,
  IconSmartphone,
  IconUsers,
  IconWallet,
  IconZap,
} from "@/components/ui-icons";
import { triggerHaptic } from "@/lib/android/bridge";

type NavItemDef = {
  id: string;
  label: string;
  href: string;
  icon: ReactNode;
  active: boolean;
};

function resolveMobileNav(pathname: string): {
  mode: "trip" | "global";
  items: NavItemDef[];
} {
  // Collaborative trip routes: /trips/[tripId]/*
  const collabMatch = /^\/trips\/([^/]+)(?:\/([^/?#]+))?/.exec(pathname);
  if (collabMatch && collabMatch[1] && collabMatch[1] !== "new") {
    const tripId = decodeURIComponent(collabMatch[1]);
    const sub = collabMatch[2] ?? "collaborate";
    const enc = encodeURIComponent(tripId);
    return {
      mode: "trip",
      items: [
        {
          id: "trip-plan",
          label: "行程",
          href: `/trips/${enc}/plan`,
          icon: <IconCalendar size={20} />,
          active: sub === "plan" || sub === "plans",
        },
        {
          id: "trip-map",
          label: "地图",
          href: `/trips/${enc}/map`,
          icon: <IconMap size={20} />,
          active: sub === "map",
        },
        {
          id: "trip-collab",
          label: "共创",
          href: `/trips/${enc}/collaborate`,
          icon: <IconUsers size={20} />,
          active:
            sub === "collaborate" ||
            sub === "materials" ||
            sub === "negotiation" ||
            sub === "transport" ||
            sub === "join",
        },
        {
          id: "trip-ledger",
          label: "账本",
          href: `/trips/${enc}/plan?tab=ledger#cost-ledger`,
          icon: <IconWallet size={20} />,
          active: false,
        },
        {
          id: "trip-live",
          label: "应变",
          href: `/trips/${enc}/live`,
          icon: <IconZap size={20} />,
          active: sub === "live",
        },
      ],
    };
  }

  // Editorial canvas routes: /trip/[id] or /share/[id]
  const editorialMatch = /^\/(trip|share)\/([^/]+)/.exec(pathname);
  if (editorialMatch && editorialMatch[2]) {
    const kind = editorialMatch[1];
    const tripId = decodeURIComponent(editorialMatch[2]);
    const enc = encodeURIComponent(tripId);
    return {
      mode: "trip",
      items: [
        {
          id: "ed-plan",
          label: "行程",
          href: `/trip/${enc}`,
          icon: <IconCalendar size={20} />,
          active: kind === "trip",
        },
        {
          id: "ed-map",
          label: "地图",
          href: `/trip/${enc}?focus=map`,
          icon: <IconMap size={20} />,
          active: false,
        },
        {
          id: "ed-collab",
          label: "共创",
          href: `/trips/new?template=${enc}`,
          icon: <IconUsers size={20} />,
          active: false,
        },
        {
          id: "ed-ledger",
          label: "账本",
          href: `/share/${enc}#budget-overview`,
          icon: <IconWallet size={20} />,
          active: false,
        },
        {
          id: "ed-share",
          label: "分享",
          href: `/share/${enc}`,
          icon: <IconShare size={20} />,
          active: kind === "share",
        },
      ],
    };
  }

  // Global navigation
  return {
    mode: "global",
    items: [
      {
        id: "global-home",
        label: "发现",
        href: "/",
        icon: <IconCompass size={20} />,
        active: pathname === "/",
      },
      {
        id: "global-my-trips",
        label: "我的行程",
        href: "/#my-trips",
        icon: <IconCalendar size={20} />,
        active: false,
      },
      {
        id: "global-new",
        label: "新建",
        href: "/trips/new",
        icon: <IconPlus size={20} />,
        active: pathname === "/trips/new",
      },
      {
        id: "global-share-target",
        label: "速贴导入",
        href: "/share-target",
        icon: <IconClipboard size={20} />,
        active: pathname.startsWith("/share-target"),
      },
      {
        id: "global-mobile",
        label: "端侧中心",
        href: "/mobile",
        icon: <IconSmartphone size={20} />,
        active: pathname.startsWith("/mobile"),
      },
    ],
  };
}

export function MobileBottomNav() {
  const pathname = usePathname() ?? "/";
  const isHiddenRoute = pathname === "/auth" || pathname.startsWith("/auth/");
  const { mode, items } = resolveMobileNav(pathname);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (isHiddenRoute) {
      delete document.documentElement.dataset.hasMobileNav;
    } else {
      document.documentElement.dataset.hasMobileNav = "true";
    }
    return () => {
      delete document.documentElement.dataset.hasMobileNav;
    };
  }, [isHiddenRoute]);

  if (isHiddenRoute) {
    return null;
  }

  return (
    <nav
      className="m3-bottom-nav no-print"
      aria-label={mode === "trip" ? "移动端行程导航" : "移动端主导航"}
    >
      <div className="m3-bottom-nav-inner">
        {items.map((item) => (
          <Link
            key={item.id}
            href={item.href}
            className={item.active ? "m3-nav-item active" : "m3-nav-item"}
            aria-current={item.active ? "page" : undefined}
            onClick={() => triggerHaptic("tick")}
          >
            <span className="m3-nav-indicator" aria-hidden="true">
              {item.icon}
            </span>
            <span className="m3-nav-label">{item.label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
