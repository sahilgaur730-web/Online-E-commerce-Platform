---
name: accessibility-audit-a11y
description: >-
  Audit and fix WCAG 2.1 AA accessibility on ShopKart Login/Signup modals (LoginModal.jsx) and
  interactive auth controls: native button type="button" password toggles, dynamic aria-label and
  aria-pressed, label htmlFor + aria-invalid + aria-describedby, focus trapping via focusTrap.js,
  role="dialog", Escape handling, focus-visible rings, and color contrast. Use when auditing or
  remediating modal/form accessibility in frontend/src/.
---

# Accessibility Audit (WCAG 2.1 AA)

Audit and remediate WCAG 2.1 AA compliance across ShopKart's authentication modal (`frontend/src/components/LoginModal.jsx`) and shared interactive controls.

## When to Use

- Auditing or fixing keyboard navigation, screen-reader semantics, or contrast in `frontend/src/components/LoginModal.jsx` or `frontend/src/pages/ProfilePage.jsx`.
- Reviewing password Show/Hide button semantics, inline error announcements, or dialog focus management (`frontend/src/utils/focusTrap.js`).

## Workflow Steps

1. **Audit password Show/Hide button semantics:**
   - Confirm the eye toggle is a native `<button type="button">` (never `<button>` without `type`, `<div>`, or `<span>`) so pressing `Enter` inside email/password inputs submits the `<form>` rather than toggling visibility.
   - Confirm it exposes a dynamic `aria-label` (`"Show password"` when masked, `"Hide password"` when visible; use distinct labels such as `"Show confirm password"` / `"Hide confirm password"` if a separate confirm-password toggle is present) and `aria-pressed={showPassword}`.
   - Verify the icon (`Eye` / `EyeOff` from `lucide-react`) has `aria-hidden="true"` so screen readers announce the button label cleanly.
2. **Audit labels, inline errors, and form ARIA wiring:**
   - Verify every `<input>` (`#auth-name`, `#auth-store-name`, `#auth-email`, `#auth-phone`, `#auth-password`, and confirm-password) has a visible, programmatically linked `<label htmlFor="...">` — never rely on `placeholder` alone.
   - Verify each field sets `aria-invalid={Boolean(fieldErrors.<field>)}` and `aria-describedby` pointing to its error `<p id="...">` when invalid.
   - Verify form-level error banners use `role="alert"` and inline field errors use `role="alert"` or `aria-live="polite"`.
3. **Audit modal dialog semantics and focus trap:**
   - Verify `LoginModal.jsx` root overlay sets `role="dialog"`, `aria-modal="true"`, and `aria-labelledby="login-modal-title"`.
   - Verify `Escape` closes the modal, `Tab` / `Shift+Tab` stay trapped inside via `trapFocusInContainer(e, modalRef.current)`, initial focus moves inside on open, and focus returns to the trigger via `restoreFocusIfConnected(prevFocusRef)` (`frontend/src/utils/focusTrap.js`) on close.
   - Confirm zero nested `<button>` elements anywhere inside the modal or mode switchers.
4. **Audit keyboard focus indicators and WCAG AA color contrast:**
   - Scan `LoginModal.jsx` for `focus:outline-none` without a replacement indicator (currently inputs use `focus:outline-none` with only a 1px border color change `focus:border-sk-navy`, and buttons lack explicit `focus-visible` rings). Add high-contrast `focus-visible:ring-2 focus-visible:ring-sk-navy focus-visible:ring-offset-1` (or `focus:ring-2`) on inputs, eye toggle, close button, and action buttons.
   - Verify text and control contrast (`>= 4.5:1` normal text, `>= 3:1` UI boundaries) across ShopKart `@theme` tokens in `frontend/src/index.css` (`--color-sk-navy` `#0A3B74`, `--color-sk-orange` `#C75100`, `--color-sk-muted` `#595959`, `--color-sk-green` `#2E7D32`, `text-rose-700`, and trust/demo badges).
5. **Run automated lint & structural a11y checks:**
   - Execute from repository root:
     ```powershell
     npm --prefix frontend run lint
     node frontend/src/test/M3EmpiricalVerification.test.mjs
     ```

## Guardrails

- **Never remove `:focus-visible` or focus outlines** without providing a high-contrast visible replacement.
- **Never rely on `placeholder` text alone** in place of a programmatic `<label htmlFor>`.
- **Never use arbitrary Tailwind hex classes** (`M3EmpiricalVerification.test.mjs` enforces `@theme` tokens from `frontend/src/index.css`).

## Expected Output

- A WCAG 2.1 AA audit summary listing pass/fail findings with exact file/line references and applied fixes across `LoginModal.jsx` (and `focusTrap.js` / `index.css` if touched).
- Clean results from `oxlint` and `src/test/M3EmpiricalVerification.test.mjs`.
