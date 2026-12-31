---
name: "SmartScribe"
description: "An accessible, calm, and trustworthy design system for connecting students needing exam writers or readers with verified volunteers."
---

## Overview

SmartScribe is an assistive exam-coordination platform built for clarity, calm, and universal accessibility. Its visual language pairs a deep academic blue primary with a reassuring teal accent on crisp white and light grey surfaces. Every interaction prioritizes legibility, generous touch targets, unmistakable focus indicators, and multi-modal status communication (icon + text, never color alone) so students, volunteers, and administrators can act with confidence under time-sensitive exam schedules.

The aesthetic follows a **Corporate / Modern** utility structure inspired by structured Bootstrap-style 12-column grids, clean cards, tabular data views, and clearly labelled forms.

## Colors

The palette anchors trust in deep academic blue (`primary`) and calm guidance in teal (`secondary`), set against high-key white (`surface-container-lowest`) and soft cool-grey (`surface`, `surface-container-low`) backgrounds. Semantic status tokens (`success`, `warning`, `error`) are reserved strictly for system feedback, verification states, and validation—always paired with an icon and explicit text label.

```yaml
colors:
  success: "#146C2E"
  on-success: "#FFFFFF"
  success-container: "#DCFCE7"
  on-success-container: "#0F5323"
  warning: "#9A4D00"
  on-warning: "#FFFFFF"
  warning-container: "#FEF3C7"
  on-warning-container: "#78350F"
  light:
    primary: "#002655"
    on-primary: "#FFFFFF"
    primary-container: "#133C75"
    on-primary-container: "#FFFFFF"
    secondary: "#00696D"
    on-secondary: "#FFFFFF"
    secondary-container: "#D2F4F6"
    on-secondary-container: "#003739"
    tertiary: "#431D00"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#642E00"
    on-tertiary-container: "#FFE8D6"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F5F7FA"
    on-background: "#1A1B20"
    surface: "#F5F7FA"
    surface-dim: "#DAD9DF"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F0F2F6"
    surface-container: "#E8EBF1"
    surface-container-high: "#E0E4EC"
    surface-container-highest: "#D8DCE6"
    on-surface: "#1A1B20"
    surface-variant: "#E0E2ED"
    on-surface-variant: "#434750"
    outline: "#5B5E68"
    outline-variant: "#C3C6D1"
    inverse-surface: "#2F3035"
    inverse-on-surface: "#F1F0F6"
    inverse-primary: "#ABC7FF"
  dark:
    primary: "#ABC7FF"
    on-primary: "#002F66"
    primary-container: "#133C75"
    on-primary-container: "#FFFFFF"
    secondary: "#81D4D8"
    on-secondary: "#003739"
    secondary-container: "#006F73"
    on-secondary-container: "#9BEEF2"
    tertiary: "#FFB688"
    on-tertiary: "#512400"
    tertiary-container: "#642E00"
    on-tertiary-container: "#FFE8D6"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#121317"
    on-background: "#E2E2E7"
    surface: "#121317"
    surface-dim: "#121317"
    surface-bright: "#38393D"
    surface-container-lowest: "#0D0E12"
    surface-container-low: "#1A1B20"
    surface-container: "#1E2024"
    surface-container-high: "#282A2E"
    surface-container-highest: "#333539"
    on-surface: "#E2E2E7"
    surface-variant: "#434750"
    on-surface-variant: "#C3C6D1"
    outline: "#8D909B"
    outline-variant: "#434750"
    inverse-surface: "#E2E2E7"
    inverse-on-surface: "#2F3035"
    inverse-primary: "#3B5E99"
```

## Typography

SmartScribe uses **Atkinson Hyperlegible** for headings and interface labels—engineered specifically for low-vision legibility with distinct letterforms—paired with **Andika** for body copy and **Fragment Mono** for request IDs and tabular timestamps. Base body copy and form labels are set at **16px** (`1rem`) minimum to guarantee comfortable reading and 200% zoom resilience.

```yaml
typography:
  display-lg:
    fontFamily: "Atkinson Hyperlegible"
    fontSize: 44px
    fontWeight: 700
    lineHeight: 52px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Atkinson Hyperlegible"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Atkinson Hyperlegible"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 40px
    letterSpacing: -0.25px
  headline-lg-mobile:
    fontFamily: "Atkinson Hyperlegible"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: 0px
  headline-md:
    fontFamily: "Atkinson Hyperlegible"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Atkinson Hyperlegible"
    fontSize: 20px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Andika"
    fontSize: 18px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0px
  body-md:
    fontFamily: "Andika"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Atkinson Hyperlegible"
    fontSize: 16px
    fontWeight: 700
    lineHeight: 22px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Atkinson Hyperlegible"
    fontSize: 14px
    fontWeight: 700
    lineHeight: 20px
    letterSpacing: 0.1px
  mono-md:
    fontFamily: "Fragment Mono"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0.2px
```

## Layout & Spacing

SmartScribe uses a responsive **12-column Bootstrap-style container grid** (`max-w-7xl` / `1280px` on desktop with `24px` gutters; single-column or 4-column fluid stack with `16px` gutters on mobile). Spacing follows a strict `4px` / `8px` rhythmic scale so form fields, cards, and navigation align cleanly across all 15 screens.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy relies on **tonal surface contrast** (`surface` light grey background `#F5F7FA` against crisp white `#FFFFFF` `surface-container-lowest` cards) paired with **crisp 1px `outline-variant` borders** and subtle ambient shadows (`shadow-sm`). Interactive focus states never rely on subtle color shifts alone: every focusable control displays a high-contrast `3px` outer focus ring (`ring-2 ring-offset-2 ring-light-primary`).

## Shapes

Corners are friendly, approachable, and structured—moderate rounding on cards and form inputs (`8px`–`12px`) with pill-shaped status badges (`9999px`) so status indicators are visually distinct from rectangular action buttons.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is calm, purposeful, and honors `prefers-reduced-motion`. Interactive controls respond within `100ms` to confirm clicks and focus transitions without distracting bounce or continuous animation.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Calm, encouraging, plain-spoken, and respectful. Avoid bureaucratic jargon ("applicant", "intake") and marketing buzzwords ("revolutionize", "seamless"). Use clear everyday terms: **Student**, **Volunteer**, **Exam Request**, **Assignment**.
- **Capitalisation:** Sentence case for headings, form labels, and status badges; clear verb-first action labels on buttons (`Request Exam Assistance`, `Sign In to SmartScribe`, `Create Account`).
- **Accessibility & States:** Every status badge includes both a Material Symbols icon and text (`Verified`, `Pending Review`, `Action Required`). Every form shows inline validation guidance, clear required indicators, and a visible summary banner for error or success states.
- **Numbers & Dates:** Use `tabular-nums` for dates, times, and Request IDs (`REQ-2026-0412`). Format dates unambiguously (`14 May 2026`, `09:30 AM – 12:30 PM`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Alert** → `@components/alert.html` — `alert-info`
- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
