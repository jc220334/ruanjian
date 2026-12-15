"use client";

import type { ReactNode } from "react";

export function GlassBar({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`glass-panel ${className}`}>{children}</div>;
}
