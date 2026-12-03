---
name: browser-ui-tester
description: >-
  Run automated live-browser UI and auth verification against ShopKart at http://localhost:5173
  using Antigravity's browser tool (or Playwright if installed): test Login/Signup modal desktop and
  mobile layouts, password Show/Hide toggling, inline validation errors, console/network cleanliness,
  and dev-mode 1-Click Demo Account login flows. Use when verifying frontend UI and auth flows end-to-end.
---

# Browser UI Tester

Execute live-browser functional, visual, and console/network verification against the running ShopKart Vite frontend (`http://localhost:5173`) and proxied Spring Boot backend (`http://localhost:8080`).

## When to Use

- Verifying Login and Signup modal flows in `frontend/src/components/LoginModal.jsx` after UI, validation, or security edits.
- Checking desktop (`1440x900`) and mobile (`375x812`) responsive layout alignment, password visibility toggling, inline error states, and dev-only 1-Click Demo Account logins (`Buyer`, `Seller`, `Admin`).

## Workflow Steps

1. **Verify frontend & backend runtime availability first:**
   - Confirm Vite dev server is reachable at `http://localhost:5173` (`frontend/vite.config.js` proxies `/api` to `VITE_BACKEND_TARGET || http://localhost:8080`) and backend responds on `http://localhost:8080/api/products`.
   - If either server is down, start or report exact commands:
     - Backend (`dev` profile): `.\mvnw.cmd -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=dev`
     - Frontend: `npm --prefix frontend run dev`
   - Use Antigravity's browser tool as primary runner (note: Playwright is not installed in `frontend/package.json`; use Playwright only if explicitly installed locally).
2. **Test Login and Signup modal layout on desktop and mobile viewports:**
   - Open `http://localhost:5173` and open `LoginModal.jsx` via `Navbar.jsx`:
     - Desktop (`1440x900`): click `"Sign In"` in the top-right header, then click `"Login / Sign Up"` inside the account dropdown (or `"Become a Seller"` for seller registration).
     - Mobile (`375x812`): click the hamburger button (`aria-label="Open navigation menu"`), then click `"Login / Sign Up"`.
   - Inspect both `'login'` and `'register'` ("New to ShopKart? Create an account") states at Desktop (`1440x900`) and Mobile (`375x812`):
     - Confirm `document.documentElement.scrollWidth <= window.innerWidth` (zero horizontal overflow).
     - Confirm all icons (`lucide-react`), badges, inputs, and buttons align cleanly without clipping or overlap.
3. **Test password visibility toggle behavior:**
   - Verify `#auth-password` defaults to `type="password"`.
   - Focus `#auth-password`, enter a test string, click the Show/Hide eye `<button type="button">`:
     - Assert input `type` becomes `"text"`, `aria-pressed` becomes `"true"`, the entered value is preserved, focus remains on `#auth-password` (or is cleanly retained without jumping out of the field), and no layout shift occurs.
   - Click the eye button a second time:
     - Assert input `type` returns to `"password"`, `aria-pressed` becomes `"false"`, and both input value and focus remain intact.
   - Press `Enter` inside the password input and confirm it submits the form rather than toggling the eye button.
4. **Test empty and invalid submissions:**
   - Submit with empty fields, malformed email (e.g., `invalid-email`), short password (`123`), and mismatched confirm-password (in signup mode).
   - Confirm inline validation errors (`aria-invalid="true"`, error text) and `role="alert"` render cleanly without triggering failed 5xx network requests, uncaught `console.error`, or `pageerror`.
5. **Test 1-Click Demo Account login flows (dev mode only):**
   - When running Vite in dev mode (`import.meta.env.DEV`), verify the `Buyer`, `Seller`, and `Admin` demo buttons appear in `LoginModal.jsx`.
   - Click `Buyer` (and verify `Seller`/`Admin` as needed): confirm `POST /api/auth/login` returns `200`, `localStorage.getItem('shopkart_token')` is set, the modal closes cleanly, and `Navbar.jsx` reflects the authenticated user role. Open the account menu (or mobile drawer) and click `Logout` afterwards to leave clean state.
6. **Capture failure screenshots & inspect logs:**
   - Check browser console logs and network log for every step; capture a screenshot of any layout defect, broken icon, or error state.

## Guardrails

- **Strict failure gate:** fail the run immediately if any uncaught console error, `pageerror`, broken SVG/image (`naturalWidth === 0`), layout overlap, horizontal overflow, or 5xx `/api/auth/*` response occurs.
- **Screenshot on visual failure:** always capture and save a screenshot of any visual or layout failure before reporting.
- **No fabricated passes:** if the frontend or backend server is unreachable, mark the test as `FAIL` / `BLOCKED` and do not report `PASS`.
- **Never kill unrelated background processes** or test destructive mutations against production data.

## Expected Output

A structured browser verification matrix:

```markdown
| Check | Viewport | Status | Details / Screenshot |
|---|---|---|---|
| Modal Layout (Login & Signup) | 1440x900, 375x812 | PASS / FAIL | ... |
| Password Toggle (Mask/Unmask/Refocus) | 1440x900 | PASS / FAIL | ... |
| Empty/Invalid Form Validation | 1440x900 | PASS / FAIL | ... |
| 1-Click Demo Login (Dev Mode) | 1440x900 | PASS / FAIL | ... |
| Console Errors & 5xx Network | All | PASS / FAIL | ... |
```
