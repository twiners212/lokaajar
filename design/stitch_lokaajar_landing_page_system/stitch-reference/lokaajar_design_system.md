---
name: "LokaAjar Design System (Editorial Academic Clarity)"
description: "A clean, calm, task-first Indonesian K-12 academic workspace design system built on Warm Paper, Pure White cards, Deep Cobalt actions, and 1px hairline borders."
---

# LokaAjar Design System (Editorial Academic Clarity)

## Overview

Editorial Academic Clarity — a clean, calm, task-first Indonesian K-12 academic workspace designed for speed, scannable density, low-end mobile performance, and crisp readability on 720p classroom projectors and printed PDFs.

- Strictly NO dark green vertical sidebar, NO floating yellow CTA bar, NO floating WhatsApp button, NO decorative gradients, and NO heavy drop shadows.
- Structure relies on crisp 1px hairline borders, generous whitespace, and clear visual hierarchy.
- Accessibility: WCAG 2.1 AA contrast (>= 4.5:1 text, >= 3:1 UI). Never rely on color alone for status; always pair icon + color + explicit Indonesian text label.

## Colors

The palette pairs a calm Warm Paper canvas (`#FAF9F6`) and Pure White elevated surfaces (`#FFFFFF`) with Deep Cobalt (`#1E40AF`) for primary actions, active pillar tabs, and key links. Semantic status roles (Emerald, Amber, Crimson, Sky) are reserved strictly for system states such as exam sync, KKTP mastery, offline auto-save, and anti-cheat alerts.

```yaml
colors:
  light:
    primary: "#1E40AF"
    on-primary: "#FFFFFF"
    primary-hover: "#1E3A8A"
    on-primary-hover: "#FFFFFF"
    primary-tint: "#EFF6FF"
    on-primary-tint: "#1E40AF"
    surface: "#FAF9F6"
    on-surface: "#111827"
    surface-elevated: "#FFFFFF"
    on-surface-elevated: "#111827"
    surface-subtle: "#F1F3F7"
    on-surface-subtle: "#111827"
    text-secondary: "#4B5565"
    border-hairline: "#DDE2EC"
    outline: "#DDE2EC"
    success: "#047857"
    on-success: "#FFFFFF"
    success-container: "#ECFDF5"
    on-success-container: "#047857"
    warning: "#B45309"
    on-warning: "#FFFFFF"
    warning-container: "#FFFBEB"
    on-warning-container: "#B45309"
    danger: "#B91C1C"
    on-danger: "#FFFFFF"
    danger-container: "#FEF2F2"
    on-danger-container: "#B91C1C"
    info: "#0369A1"
    on-info: "#FFFFFF"
    info-container: "#F0F9FF"
    on-info-container: "#0369A1"
  dark:
    primary: "#60A5FA"
    on-primary: "#0F141E"
    primary-hover: "#93C5FD"
    on-primary-hover: "#0F141E"
    primary-tint: "#172554"
    on-primary-tint: "#93C5FD"
    surface: "#0F141E"
    on-surface: "#F3F5F9"
    surface-elevated: "#171F2E"
    on-surface-elevated: "#F3F5F9"
    surface-subtle: "#1F293B"
    on-surface-subtle: "#F3F5F9"
    text-secondary: "#A7B4C9"
    border-hairline: "#2D3A50"
    outline: "#2D3A50"
    success: "#34D399"
    on-success: "#0F141E"
    success-container: "#064E3B"
    on-success-container: "#34D399"
    warning: "#FBBF24"
    on-warning: "#0F141E"
    warning-container: "#78350F"
    on-warning-container: "#FBBF24"
    danger: "#FCA5A5"
    on-danger: "#0F141E"
    danger-container: "#7F1D1D"
    on-danger-container: "#FEE2E2"
    info: "#38BDF8"
    on-info: "#0F141E"
    info-container: "#0C4A6E"
    on-info-container: "#3DBFF8"
```

## Typography

- Primary UI & Question Font: **Plus Jakarta Sans** (fallback: Inter).
- Tabular Numerals: Strict `tabular-nums` enabled on all exam timers, scores, KKTP percentages, CTT metrics (P, D, Alpha), pricing figures, and attendance counts.
- Formal Print / School Letterhead Font: **Instrument Serif** (only for formal PDF letterhead previews).
- Type Scale: Projector Display 28px–36px Bold; Page Title 22px–24px SemiBold; Section Heading 16px–18px SemiBold; Body/Exam Question 15px–16px Regular (line-height 1.6); Caption/Metadata 12px–13px Medium.

```yaml
typography:
  display-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.15px
  title-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  title-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 26px
    letterSpacing: 0px
  body-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
  letterhead-serif:
    fontFamily: "Instrument Serif"
    fontSize: 20px
    fontWeight: 400
    lineHeight: 26px
    letterSpacing: 0px
```

## Layout & Spacing

- 4px spacing grid (8px, 12px, 16px, 24px, 32px).
- Max content width 1280px for standard staff screens and marketing pages; fluid full-width for Live Proctor Monitor (SCR-08) and Gradebook (SCR-10).
- Staff Desktop Navigation: Two-level horizontal header. Level 1 Global Topbar (56px height) with LokaAjar logo + school name on left, 4 pillar tabs in center ("Kurikulum & Dokumen", "Bank Soal & Ujian", "Analisis & Nilai", "Permainan Kelas"), and right utility cluster ("Ctrl+K" search button, compact AI Quota pill, Role Switcher dropdown, Light/Dark toggle, Profile/Settings menu). Level 2 Contextual Sub-Tabs (44px height) directly beneath.
- Student Mobile Interface: Zero-chrome layout (no sidebar, no school menu). Minimal 48px top header, 1 question per viewport, minimum 48px touch height for answer options with 12px vertical gap, and sticky bottom action bar.
- Fullscreen Distraction-Free Mode for Live Proctor (SCR-08) and Classroom Game Projector (SCR-11, zero-scroll at 1280x720).

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  3xl: 48px
  section: 64px
```

## Elevation & Depth

Flat surfaces separated by 1px solid `#DDE2EC` borders (`#2D3A50` in dark mode). Subtle shadows are reserved strictly for dropdowns, popovers, and modals — never on standard cards or containers.

## Shapes

Corner radius is crisp and disciplined — `6px` for buttons and inputs, `8px` for cards and panels, and pill-shaped (`9999px`) ONLY for compact status pills/badges.

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 8px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp, immediate, and restrained. Interactive state changes (button hover, tab switches, billing toggle) respond within 120ms. Nothing loops, and nothing moves purely for decoration. Respect `prefers-reduced-motion`.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Direct, grounded, and respectful of Indonesian K-12 educators' time. Clear Indonesian terms ("Ajukan Uji Coba Gratis", "Paket Sekolah", "Tersinkron") without marketing hype.
- **Capitalisation:** Sentence case for headings and body copy; concise title case for navigation tabs and primary action buttons.
- **Terminology:** Use official Permendikdasmen No. 13 Tahun 2025 terms consistently (Prota, Promes, ATP, RPM, LKPD, KKTP, e-Rapor).
- **Numbers & currency:** Format Indonesian Rupiah as `Rp990.000/tahun` with dot thousand separators and `tabular-nums`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
