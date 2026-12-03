---
name: e2e-auth-flow-verifier
description: >-
  Run live end-to-end authentication flow verification on http://localhost:5173 using Antigravity's
  browser tool (or Playwright if installed): signup -> auto-login -> reload persistence -> logout ->
  re-login -> wrong-password error check, loading states, password Show/Hide toggles, console/5xx audit,
  and modal layout check (close button vs error banner). Use for full E2E auth sign-off.
---

# E2E Auth Flow Verifier

Verify the complete production user authentication journey live against ShopKart (`http://localhost:5173` proxied to `http://localhost:8080`).

## When to Use

- Signing off on end-to-end Login, Signup, and session persistence after changes to `LoginModal.jsx`, `AuthContext.jsx`, `Navbar.jsx`, `client.js`, or backend auth/security classes.
- Confirming that real user registration (not just dev 1-Click Demo buttons) persists across page reloads, logs out cleanly, logs back in, and handles wrong-password errors gracefully.

## Workflow Steps

1. **Confirm live servers and tooling:**
   - Verify Vite frontend is running at `http://localhost:5173` (`npm --prefix frontend run dev`) and Spring Boot backend is reachable at `http://localhost:8080/api/products` (`.\mvnw.cmd spring-boot:run "-Dspring-boot.run.profiles=dev"` — note quotes around `"-Dspring-boot.run.profiles=dev"` in PowerShell).
   - Use Antigravity's browser tool as the primary runner (Playwright is not listed in `frontend/package.json`; use Playwright only if installed locally).
2. **Execute the full signup -> reload -> logout -> login -> negative journey:**
   - **Step A — Fresh Signup & Auto-Login:**
     - Open `http://localhost:5173`, click `Sign In` -> `Login / Sign Up` in `Navbar.jsx`, then switch to `New to ShopKart? Create an account`.
     - Generate a unique email (e.g., `e2e.<timestamp>@shopkart.com`), fill Full Name, valid Password (`Strong@123`), and Confirm Password.
     - Click `Continue` and assert: submit button enters disabled `Processing...` state during flight, `POST /api/auth/register` returns `200`, `localStorage.getItem('shopkart_token')` is populated, `LoginModal` closes automatically, and `Navbar.jsx` displays the new user's name in the header button (and `BUYER` role badge inside the opened account menu).
   - **Step B — Reload Session Persistence:**
     - Reload `http://localhost:5173` (`page.reload()`).
     - Assert `GET /api/auth/me` returns `200`, the user remains authenticated in `Navbar.jsx`, and no console errors or `401` loops occur.
   - **Step C — Logout:**
     - Click the authenticated user's name button in `Navbar.jsx` to open the account menu and click `Logout`.
     - Assert `localStorage.getItem('shopkart_token')` is removed and `Navbar.jsx` returns to guest `"Sign In"` state.
   - **Step D — Re-Login with Registered Credentials:**
     - Open `LoginModal` (`login` mode), enter the exact email and password registered in Step A, and submit.
     - Assert `POST /api/auth/login` returns `200`, modal closes, and `Navbar.jsx` shows the authenticated user again. Log out afterward.
   - **Step E — Wrong Password Negative Check:**
     - Open `LoginModal` (`login` mode), enter the registered email with an incorrect password (e.g., `WrongPass@999`), and submit.
     - Assert `POST /api/auth/login` returns `401` (not `5xx`), modal stays open, inline `role="alert"` displays `"Invalid email or password"` (never `"session expired"`), and editing the password field clears the stale alert.
3. **Verify UI controls, accessibility, and layout spacing (Desktop `1440x900` & Mobile `375x812`):**
   - Test `#auth-password` Show/Hide button in `login` mode and both `#auth-password` and `#auth-confirm-password` Show/Hide buttons in `register` mode (`type="password"` <-> `type="text"`, `aria-pressed`, value and focus preserved).
   - Inspect modal bounding boxes when the `role="alert"` error banner is visible: verify the top-right `×` close button (`aria-label="Close authentication modal"`) has clear spacing and **zero overlap** with the error banner on desktop and mobile (`scrollWidth <= innerWidth`).
4. **Audit browser console and network log:**
   - Confirm zero uncaught `console.error`, zero `pageerror`, and zero `5xx` responses across the entire journey.

## Guardrails

- **Immediate fail gate:** fail verification immediately on any uncaught console error, `pageerror`, broken layout overlap (including close `×` button overlapping the error alert), horizontal overflow, or `5xx` HTTP response.
- **Screenshot on failure:** capture and save a screenshot immediately if any visual overlap, console error, or failed flow occurs before attempting fixes.
- **No fabricated passes:** if frontend (`:5173`) or backend (`:8080`) is unreachable, mark status as `FAIL` / `BLOCKED`.

## Expected Output

An end-to-end verification report table:

```markdown
| Journey Step | Expected Result | Actual / Status | Network / Console Notes |
|---|---|---|---|
| 1. Fresh Signup & Auto-Login | `200` `/api/auth/register`, modal closes, Navbar updates | PASS / FAIL | ... |
| 2. Reload Session Persistence | `200` `/api/auth/me`, user stays signed in | PASS / FAIL | ... |
| 3. Logout | `shopkart_token` cleared, guest Navbar restored | PASS / FAIL | ... |
| 4. Re-Login | `200` `/api/auth/login`, user signed in | PASS / FAIL | ... |
| 5. Wrong Password | `401`, `"Invalid email or password"`, clears on edit | PASS / FAIL | ... |
| 6. Controls, Layout & Logs | Show/Hide works, `×` clear of alert, 0 console/5xx errors | PASS / FAIL | ... |
```
