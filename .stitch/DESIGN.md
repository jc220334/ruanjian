# Design System: Sunlit Linen & Mineral Mist — 漫游志
**Project ID:** 2211065686442249106

## 1. Visual Theme & Atmosphere
Warm editorial travel journal aesthetic floating over a sunlit handmade linen paper canvas (`#F8F6F2`). The interface feels calm, hospitable, and crafted—like planning a weekend trip over coffee at a quiet seaside table rather than staring at a SaaS admin panel.

## 2. Color & Material Rules
- **NO flat solid saturated blue/teal fills anywhere** — neither on primary buttons, active chips, badges, nor section headers.
- **Linen Paper Canvas (`#F8F6F2`):** Warm daylight paper background paired with generated cotton-paper watercolor horizon backdrops (`public/images/bg/hero-sunlit-linen-coast.jpg`, `public/images/bg/workspace-mineral-wash.jpg`).
- **Cloud White Surface (`#FFFFFF`):** Crisp elevated cards with hairline warm ink borders (`rgba(28, 38, 43, 0.09)`) and soft diffused mineral shadows.
- **Primary Mineral Silk Gradient:** Primary CTAs (`+ 新建旅行`, `保存预算`, `发布小决定`) use multi-stop desaturated mineral slate gradients (`linear-gradient(135deg, #25363f 0%, #315461 52%, #486e79 100%)` for `cobalt`, plus matched gradients for `sand`, `maple`, and `aurora`) paired with subtle top specular inner highlights (`inset 0 1px 0 rgba(255,255,255,0.24)`) and warm ink glow shadows.
- **Airy Frosted Glass Wash Pills:** Active filter chips, tabs, participation selections, and tier badges use `linear-gradient(135deg, rgba(255,254,251,0.92) 0%, rgba(229,238,240,0.86) 100%)` with crisp hairline mineral borders (`rgba(47,90,103,0.26)`) and deep mineral ink text (`#1D3A44`).
- **Dark Mode Adaptation:** Dark surfaces automatically swap `--accent-wash-bg` to a deep translucent tint and `--accent-wash-ink` to warm ivory (`#F3F0EA`) for WCAG AA contrast.

## 3. Copy & Tone Rules
- Speak like a warm, considerate travel companion — **never expose PRD or system jargon** to participants.
- Prefer calm, respectful labels: `个人预算参考` (`仅自己可见`), `同行小决定`, `我的参与方式` (`每项都看` / `日常随大家` / `请同伴帮忙定`).
- Empty states pair the bespoke watercolor spot illustration (`public/images/bg/decision-empty-vignette.jpg`) on warm ivory with concise, role-aware guidance.
