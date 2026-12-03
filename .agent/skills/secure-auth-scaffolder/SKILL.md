---
name: secure-auth-scaffolder
description: >-
  Build or upgrade ShopKart Login and Signup modals and auth forms (LoginModal.jsx, AuthContext.jsx,
  Navbar.jsx) in React 19, Vite 8, and Tailwind CSS v4 with password visibility toggles, accessible
  HTML semantics, real-time validation, double-submit guards, trust UI, and strict import.meta.env.DEV
  gating for 1-Click Demo Accounts. Use when creating, refactoring, or hardening authentication UI in frontend/src/.
---

# Secure Auth Scaffolder

Build or upgrade ShopKart authentication modals and forms (`frontend/src/components/LoginModal.jsx`, `frontend/src/context/AuthContext.jsx`) to production security and UX standards using ShopKart's Tailwind CSS v4 `@theme` design tokens and `lucide-react` icons.

## When to Use

- Upgrading `frontend/src/components/LoginModal.jsx` across its `'login'`, `'register'`, and `'seller_reg'` modes.
- Adding password Show/Hide toggles, signup password confirmation, live strength feedback, or `"Forgot Password?"` UI hooks.
- Hardening auth form HTML semantics, client-side validation, loading/double-submit guards, or dev-only gating (`import.meta.env.DEV`) for 1-Click Demo Accounts (`Buyer`, `Seller`, `Admin`).

## Workflow Steps

1. **Inspect ShopKart auth context and constraints first:**
   - Read `frontend/src/components/LoginModal.jsx`, `frontend/src/context/AuthContext.jsx`, `frontend/src/api/client.js` (`api.login`, `api.register`, `api.getMe`), `frontend/src/index.css` (`@theme` tokens), and `frontend/src/utils/focusTrap.js`.
   - Check `frontend/src/test/M3EmpiricalVerification.test.mjs` constraints: zero arbitrary Tailwind hex classes (`bg-[#...]`, `text-[#...]`), zero native `alert()`/`confirm()`/`prompt()`, and required `role="dialog"`, `aria-modal="true"`, and `Escape` handling on `LoginModal.jsx`.
2. **Add an accessible password visibility toggle:**
   - Default password inputs (`#auth-password` and signup confirm-password) to `type="password"`.
   - Render a `<button type="button">` inside the relative input wrapper using `Eye` / `EyeOff` from `lucide-react`, with `pr-10` on the `<input>` so typed characters never overlap the icon.
   - Preserve input value and keep/restore focus on the password input across toggles (e.g., via `ref.current?.focus()` after toggling or preventing focus loss on pointer down); expose dynamic `aria-label` (`"Show password"` / `"Hide password"`) and `aria-pressed`.
3. **Enforce proper HTML form semantics:**
   - Keep `noValidate` on `<form>` with custom accessible validation.
   - Set `type="email"`, `name="email"`, and `autocomplete="username"` (or `"email"`) on `#auth-email`.
   - Set `name="password"` and `autocomplete="current-password"` when `mode === 'login'`, and `autocomplete="new-password"` on password (`name="password"`) and confirm-password (`name="confirmPassword"`) inputs in `'register'` / `'seller_reg'` modes.
   - Set `name="name"` + `autocomplete="name"` on `#auth-name` and `name="phone"` + `autocomplete="tel"` on `#auth-phone`.
4. **Implement real-time validation & double-submit protection:**
   - Validate email format (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`), password length (`>= 6`, matching `backend/src/main/java/com/shopkart/dto/RegisterRequest.java`), live password strength feedback on signup, confirm-password equality on signup, and Indian mobile numbers (`/^[6-9]\d{9}$/`) when entered.
   - Clear or re-validate field errors on change/blur, render inline messages with `aria-invalid` and `aria-describedby`, and guard `handleSubmit` with both a synchronous `useRef` lock (e.g., `if (submittingRef.current || loading) return;`) and `disabled={loading}` on submit and demo buttons during requests.
5. **Add production-grade trust UI:**
   - Display a `"SECURE"` header indicator (`ShieldCheck` from `lucide-react`) using ShopKart theme tokens (`bg-sk-green-light`, `text-sk-green`, `text-sk-navy`).
   - Add a `Lock` icon (`lucide-react`) on the primary submit CTA (`Login` / `Continue` / `Register as Seller`).
   - Include a `"Forgot Password?"` hook in login mode (surface an inline status/support message or callback rather than calling a nonexistent endpoint, since `AuthController.java` exposes `/api/auth/login`, `/api/auth/register`, `/api/auth/me`, and `/api/auth/profile` only).
   - Add a transport-security footer note referencing HTTPS/TLS protection without making false client-side encryption claims.
6. **Gate 1-Click Demo Accounts strictly to dev mode:**
   - Wrap the `Buyer` / `Seller` / `Admin` 1-Click Demo buttons in `LoginModal.jsx` (and role switcher in `Navbar.jsx`) with `{import.meta.env.DEV && (...)}`.
   - Guard `loginDemo` in `frontend/src/context/AuthContext.jsx` with `if (!import.meta.env.DEV)` so production builds strip/block demo flows.
7. **Verify against ShopKart checks:**
   - Run from repository root (`frontend/package.json` defines `lint` and `build`, while `.github/workflows/ci.yml` runs `node --test src/test/*.mjs` inside `frontend/`):
     ```powershell
     npm --prefix frontend run lint
     Push-Location frontend; node --test src/test/*.mjs; Pop-Location
     npm --prefix frontend run build
     ```

## Guardrails

- **Never hardcode real credentials** or bypass backend BCrypt/JWT authentication in `AuthController.java` / `AuthService.java`.
- **Never break `client.js` or `AuthContext.jsx` contracts:** preserve `api.login`, `api.register`, `api.getMe`, `shopkart_token` storage, and `shopkart:auth_expired` event handling.
- **Never use arbitrary hex classes or native dialogs:** `M3EmpiricalVerification.test.mjs` fails on `bg-[#...]` / `text-[#...]` and `alert()` / `confirm()` / `prompt()`.
- **Never claim `"256-bit encryption"` in frontend JS:** transport confidentiality relies on HTTPS/TLS.

## Expected Output

- Updated `frontend/src/components/LoginModal.jsx` (and `AuthContext.jsx` if needed) implementing Show/Hide password toggle, semantic `autocomplete`, live signup validation + confirm password, trust UI, and `import.meta.env.DEV` demo gating.
- Passing `oxlint` (`0` errors), `node --test src/test/*.mjs`, and `vite build` output.
