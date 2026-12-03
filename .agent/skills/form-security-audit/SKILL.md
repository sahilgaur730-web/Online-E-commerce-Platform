---
name: form-security-audit
description: >-
  Audit ShopKart authentication forms (LoginModal.jsx, ProfilePage.jsx, Navbar.jsx), AuthContext.jsx,
  and frontend/src/api/client.js against OWASP authentication best practices: secret/password logging,
  user enumeration, production stripping of 1-Click Demo Accounts, JWT/Authorization handling, CSRF/CORS,
  and XSS vectors. Use when reviewing auth security or preparing a production release.
---

# Form Security Audit

Audit ShopKart's frontend authentication forms, React state hooks, and API client (`frontend/src/api/client.js`) against OWASP Authentication and Session Management standards.

## When to Use

- Reviewing `frontend/src/components/LoginModal.jsx`, `frontend/src/context/AuthContext.jsx`, `frontend/src/components/Navbar.jsx`, `frontend/src/pages/ProfilePage.jsx`, or `frontend/src/api/client.js` before release or after auth changes.
- Auditing whether `import.meta.env.DEV` demo credentials (`Buyer`, `Seller`, `Admin`) are stripped from `frontend/dist/`.
- Checking error handling, token lifecycle, CORS/CSP headers (`SecurityConfig.java`), and XSS resilience on auth inputs.

## Workflow Steps

1. **Scan for password/token exposure in logs, storage, and URLs:**
   - Inspect `LoginModal.jsx`, `AuthContext.jsx`, `ProfilePage.jsx`, `Navbar.jsx`, and `client.js` for `console.log`, `console.debug`, `console.info`, `console.warn`, or `console.error` printing `password`, `credentials`, or `token`.
   - Verify plaintext passwords are never written to `localStorage` or `sessionStorage`, never stored in `shopkart_user`, and never appended to URL query parameters (auth calls in `client.js` must remain `POST` with JSON bodies to `/auth/login` and `/auth/register`).
2. **Audit auth error messages for user enumeration:**
   - Check `LoginModal.jsx` (`handleSubmit` / `handleQuickDemo` error banners) and backend `AuthService.java` + `GlobalExceptionHandler.java`.
   - Confirm failed logins return a generic error (`"Authentication failed: Invalid credentials or session expired"` from `GlobalExceptionHandler.java`) rather than disclosing whether an email exists.
   - Flag enumeration leaks on registration/account state (e.g., `AuthService.java` returning `"Email is already registered: ..."` or `"This account has been deactivated..."`).
3. **Verify strict production stripping of 1-Click Demo Accounts & credentials:**
   - Check `LoginModal.jsx` and `Navbar.jsx` for `{import.meta.env.DEV && (...)}` around demo buttons and role switchers.
   - Inspect `AuthContext.jsx` (`loginDemo`) and run a production build (`npm --prefix frontend run build`), then scan `frontend/dist/assets/*.js` (e.g., `Select-String -Path "frontend\dist\assets\*.js" -Pattern "admin123|admin@shopkart|seller123|buyer123"`) to verify whether demo account strings are eliminated by Vite 8 / Rolldown dead-code elimination. Flag as `High` if `AuthContext` still bundles plaintext demo passwords into production JS!
4. **Inspect token storage, `Authorization` headers, CSRF, and CORS:**
   - Review `client.js` (`getHeaders`, `apiRequest`, `uploadSellerImage`) and `AuthContext.jsx` for `localStorage` JWT handling (`shopkart_token`), `Authorization: Bearer ...` attachment, absence of cookie-based `credentials: 'include'`, and 401 eviction (`shopkart:auth_expired`). Document the XSS blast radius of `localStorage` JWTs vs. `HttpOnly` cookies.
   - Cross-check `backend/src/main/java/com/shopkart/config/SecurityConfig.java` (`corsConfigurationSource` using `cors.allowed-origins` without wildcard `*` credentials, stateless `SessionCreationPolicy.STATELESS`, CSRF disabled only because auth uses stateless `Authorization: Bearer` tokens rather than cookies, and `PROD_CSP` vs. `DEV_CSP`) and `frontend/vite.config.js` (`/api` proxy) + `frontend/vercel.json`.
5. **Check XSS and input/output sanitization:**
   - Confirm zero uses of `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `new Function` in auth components and `client.js`.
   - Confirm server error strings (`err.message`) rendered in `role="alert"` banners are rendered via React JSX text escaping only.
6. **Verify transport-security wording:**
   - Check `LoginModal.jsx` trust/footer copy to confirm it references HTTPS/TLS transport security accurately and does not falsely claim `"256-bit encryption"` in frontend JavaScript.

## Guardrails

- **Cite exact evidence for every finding:** include **file path**, **line number**, **severity** (`Critical`, `High`, `Medium`, `Low`), and a **concrete fix**.
- **Never claim `"256-bit encryption"` is implemented in frontend JS** when confidentiality in transit relies on HTTPS/TLS.
- **Do not weaken existing controls:** preserve `shopkart:auth_expired` 401 token cleanup in `client.js` and `SecurityConfig.java` production lockdowns.

## Expected Output

A concise OWASP Form Security Audit Report containing:

```markdown
| Severity | Location | Finding | Concrete Fix |
|---|---|---|---|
| High | `frontend/src/context/AuthContext.jsx:82-99` | ... | ... |
```

Plus a **Production Bundle Check** result confirming whether `npm --prefix frontend run build` strips demo UI and credentials from `frontend/dist/`.
