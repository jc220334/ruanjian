# Design System: Coastal Daylight — 周末共创
**Project ID:** 2211065686442249106

## 1. Visual Theme & Atmosphere
Airy, sunlit Coastal Daylight Resort aesthetic designed for collaborative weekend trip planning. The interface feels calm, hospitable, and effortless—like planning a seaside getaway on a bright Saturday morning. Surfaces float over a breezy sea-mist canvas with subtle warm sunrise and coastal aqua washes, generous whitespace, soft elevation, and clear separation between shared group commitments and personal itinerary branches.

## 2. Color Palette & Roles
* **Sea-Mist Canvas (`#F6FAF9`):** Primary application background canvas, creating an airy, glare-free daylight backdrop across all pages.
* **Cloud White Surface (`#FFFFFF`):** Elevated cards, comparison panels, timeline blocks, and navigation containers.
* **Soft Seafoam Surface (`#EDF4F2`):** Secondary inset containers, utility ribbons, table headers, and subtle metric chip backgrounds.
* **Coastal Teal (`#0F766E`):** Primary brand and action color used for primary buttons, active stepper indicators, shared timeline markers, and the recommended plan highlight.
* **Deep Coastal Teal (`#115E59`):** Hover and active state for primary buttons and strong interactive accents.
* **Sea-Breeze Mint (`#2A9D8F`):** Tertiary positive accent used for consensus checkmarks, confirmed status badges, and secondary progress indicators.
* **Sunset Terracotta (`#E07A5F`):** Warm vacation accent used for the landing hero primary CTA, personal branch timeline markers, dashed branch outlines, and conflict decision highlights.
* **Coastal Pine Ink (`#132A2E`):** Primary headings, prices, and high-emphasis typography.
* **Slate Teal Ink (`#3D5A5E`):** Body copy, descriptions, and secondary labels.
* **Muted Sea Slate (`#648085`):** Supporting hints, timestamps, and metadata captions.
* **Sea-Glass Hairline (`#DDEAE7`):** Crisp 1px card and section dividers.
* **Sea-Glass Strong (`#C6DCD7`):** Interactive input and button borders.

## 3. Typography Rules
* **Display & Headings:** Geometric modern sans-serif (`Outfit` paired with clean CJK sans-serif fallback), medium-to-bold weights (`600`–`800`), tight display letter-spacing (`-0.025em`) for editorial punch.
* **Body & UI Copy:** Humanist legible sans-serif (`Plus Jakarta Sans` paired with `PingFang SC` / `Microsoft YaHei` / `Noto Sans SC`), regular and semibold weights (`400`–`600`), generous line-height (`1.65`–`1.72`) for comfortable Chinese reading.
* **Tabular Metrics:** Strict `tabular-nums` alignment on all budgets, member costs, departure times, and count chips.

## 4. Component Stylings
* **Unified Top Navigation & Stepper:** Sticky translucent white frosted glass top bar (`rgba(255, 255, 255, 0.86)` with backdrop blur), brand mark on left, centered pill-shaped 3-step horizontal stepper (`1 整理共识`, `2 比较方案`, `3 共享行程`), compact secondary utility links on right, and a slim `#EDF4F2` horizontal member identity ribbon tucked cleanly below.
* **Buttons:** Pill-friendly rounded rectangles (`12px` radius), crisp 1px `#C6DCD7` borders on secondary buttons, smooth subtle elevation on primary Coastal Teal (`#0F766E`) buttons, and warm Sunset Terracotta (`#E07A5F`) for the main landing hero CTA.
* **Cards & Containers:** Generously rounded (`18px`–`22px` radius) Cloud White `#FFFFFF` cards with crisp `1px solid #DDEAE7` borders and whisper-soft coastal shadows (`0 8px 28px -12px rgba(19, 42, 46, 0.08)`).
* **Plan Comparison Cards:** Distinct daylight resort headers—warm sunset sand wash (`#FFF4EE` to `#FDE5D9`) for Experience, elevated signature Coastal Teal (`#0F766E` to `#1B8B82`) for Recommended Balanced, and fresh seafoam mint wash (`#ECF8F5` to `#D7F0E9`) for Budget—with horizontal per-member cost bars.
* **Branching Timeline:** Vertical gradient rail transitioning from Coastal Teal (`#0F766E`) to Sunset Terracotta (`#E07A5F`); shared segments sit on clean white cards while personal branches sit slightly indented with dashed `#E07A5F` borders and warm `#FFF8F5` tint.

## 5. Layout Principles
* **Top-Down Wide Canvas:** No heavy dark left sidebar; wide 12-column responsive Bento grid (`max-width: 1240px`) maximizes horizontal breathing room for multi-column comparisons and timelines.
* **Balanced Whitespace:** Generous outer padding (`24px`–`32px`), consistent `20px` grid gaps, and clear visual hierarchy from summary metrics at the top down to detailed evidence and ledgers.
