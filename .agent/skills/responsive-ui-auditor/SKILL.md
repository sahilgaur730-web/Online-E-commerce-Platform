---
name: responsive-ui-auditor
description: >-
  Audit and fix React and Tailwind CSS user interfaces across desktop, tablet, and mobile viewports (1440px, 768px, 375px), verifying design-system tokens, horizontal overflow, form validation feedback, double-submit overlays, error recovery, and accessibility. Use when polishing UI responsiveness, auditing Tailwind v4 theme tokens, or reviewing checkout UX.
---

# Responsive UI Auditor

Audit and harden React and Tailwind CSS interfaces for multi-viewport layout stability, Tailwind v4 `@theme` token consistency, resilient transactional UX, and WCAG accessibility.

## Use this skill when

- Auditing React + Vite + Tailwind CSS v4 pages and components across Desktop (`1440px`), Tablet (`768px`), and Mobile (`375px`).
- Eliminating hardcoded hex classes (`bg-[#...]`, `text-[#...]`) in favor of semantic `@theme` tokens (`--color-*`) and removing legacy CSS collisions.
- Reviewing checkout, payment, or form flows for double-submit modal locks, preserved state + retry CTAs on failure, and accessible inline validation.
- Fixing horizontal overflow, touch-target sizing (`>= 44x44px`), keyboard/ARIA modal semantics, image fallbacks, or CLS layout shifts.

## Do not use this skill when

- Authoring cross-browser Playwright or Cypress E2E functional test suites — use `e2e-testing-patterns` (pair with it after fixing UI issues).
- Splitting oversized non-UI business logic or backend services — use `code-refactoring-refactor-clean` or `java-clean-architecture`.
- Configuring Vercel rewrites, Nginx SPA fallback, or CI build jobs — use `repo-docs-ci-packager`.

## Instructions

### 1. Design System and Tailwind CSS v4 Token Audit

1. Inspect the CSS entry point (`@import "tailwindcss";` and `@theme { --color-... }` plus `:root` variables). Confirm PostCSS config does not clash with `@tailwindcss/vite` in monorepo or dual-root setups.
2. Scan all `.jsx` / `.tsx` files for arbitrary color classes matching `(?:bg|text|border|fill|stroke|ring)-\[#[0-9a-fA-F]+\]` and replace them with semantic theme tokens (`bg-sk-bg`, `text-sk-navy`, etc.), merging conditional classes cleanly via `clsx` + `tailwind-merge`.
3. Verify shared container classes enforce symmetric padding and centered max-widths without breaking mobile edge spacing.

### 2. Multi-Viewport Layout and Overflow Audit (`1440px` / `768px` / `375px`)

1. Verify root `html, body` overflow guards (`overflow-x: hidden; width: 100%;`) and add `min-w-0` on shrinking flex/grid children so long product titles or emails truncate instead of widening the viewport.
2. Audit all three target viewports:
   - **Mobile (`375px`)**: single/2-column compact product grids, slide-over filter drawers (`md:hidden`), collapsed mobile header, minimum `44x44px` tap targets.
   - **Tablet (`768px`)**: balanced container gutters, responsive 2–3 column grids, non-clipping sticky bars.
   - **Desktop (`1440px`)**: `max-w-[1280px]` centering, multi-column checkout splits (`lg:col-span-8` / `lg:col-span-4`), sticky order summary cards.
3. Enforce fixed image aspect containers (`aspect-square`) and deterministic `onError` image fallback handlers to prevent Cumulative Layout Shift (CLS) and broken icons.

### 3. Resilient Transaction UX and Form Validation

1. Guard async submit handlers (`if (isSubmitting) return;`) and render a blocking processing overlay (`role="status"`, `aria-live="polite"`, `aria-busy="true"`) so users cannot double-charge or double-submit orders.
2. Replace native `alert()`/`confirm()` dialogs with accessible inline toasts or recovery modals (`role="alertdialog"`, `aria-modal="true"`) that preserve cart/form state and expose explicit Retry and Cancel buttons.
3. Wire form inputs with explicit `<label>`/`htmlFor`, `aria-invalid`, and `aria-describedby` error messages on blur and submit.

### 4. Accessibility and Motion Hygiene

1. Confirm semantic landmarks (`<header>`, `<nav>`, `<main>`, `<footer>`).
2. Verify keyboard `Escape` closing and focus return on modals/drawers, WCAG AA contrast ratios, and `@media (prefers-reduced-motion: reduce)` fallbacks.

### ShopKart Stack Conventions

- **Frontend Root (`frontend/`)**:
  - React `19.2.8`, Vite `8.3.0` (`frontend/vite.config.js` sets `css.postcss.plugins: []` to isolate from root `postcss.config.mjs`), Tailwind CSS `4.3.3` (`@tailwindcss/vite`), `oxlint` `1.81.0`.
  - State-based `currentView` routing in `frontend/src/App.jsx` (no `react-router-dom`).
- **Design Tokens & Reference Components**:
  - `frontend/src/index.css`: defines `@theme` (`--color-sk-navy`, `--color-sk-orange`, `--color-sk-green`, `--color-sk-surface`, `--color-sk-bg`), `.app-container`, and `prefers-reduced-motion`.
  - `frontend/src/pages/CheckoutPage.jsx`: implements `role="status"` processing overlay, `role="alertdialog"` failure modal, and `isSubmitting` guard.
  - `frontend/src/components/ProductCard.jsx`: uses `aspect-square` and `imageFallback.js`.
- **Verified ShopKart Gaps to Catch**:
  - `frontend/src/App.jsx:111` still uses arbitrary hex classes `bg-[#F1F3F6] text-[#212121]` instead of `bg-sk-bg`.
  - `frontend/src/App.jsx:75` still calls blocking `alert(...)` in `handleWishlistToggle`.
  - `frontend/src/test/M3EmpiricalVerification.test.mjs:80-85` checks zero arbitrary hexes only on 4 core files rather than all `pages/` and `components/`.

## Safety

- Never break ShopKart's state-based `currentView` navigation or `Idempotency-Key` request flow in `frontend/src/api/client.js` during UI refactors.
- Avoid slapping `overflow-x: hidden` onto individual broken widgets instead of fixing `min-w-0` or responsive grid wrapping.

## Verification

1. Run lint, structural/challenge Node tests, and production Vite build from `frontend/`:

   ```bash
   cd frontend && npm run lint && node --test src/test/*.mjs && npm run build
   ```

2. Inspect rendered `1440x900`, `768x1024`, and `375x812` viewports to confirm `document.documentElement.scrollWidth <= window.innerWidth`, accessible modal/form states, and zero console errors. Pass criterion: `oxlint` reports `0` errors, all `.mjs` checks pass, and `vite build` succeeds cleanly.

## Related Skills

- `e2e-testing-patterns` — Automating Playwright visual, viewport, and `@axe-core/playwright` E2E checks.
- `code-refactoring-refactor-clean` — Splitting large JSX page components cleanly.
- `repo-docs-ci-packager` — Ensuring all frontend `.mjs` checks, `oxlint`, and `vercel.json` headers run in CI/deployment.
