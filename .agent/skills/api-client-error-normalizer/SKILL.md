---
name: api-client-error-normalizer
description: >-
  Audit and fix frontend/src/api/client.js interceptors, AuthContext.jsx session rehydration, and
  LoginModal.jsx error state handling: strip stale Authorization headers on /auth/login and /auth/register,
  prevent 401 login/signup failures from triggering "session expired", map 400/401/409/5xx cleanly,
  and auto-clear stale alerts on input edit or mode switch. Use when debugging frontend auth errors.
---

# API Client & Auth Error Normalizer

Harden `frontend/src/api/client.js`, `frontend/src/context/AuthContext.jsx`, and `frontend/src/components/LoginModal.jsx` so auth errors are accurate, context-aware, and non-leaky.

## When to Use

- Failed login/signup attempts (`401` or `409`) mistakenly display `"session expired"` or wipe valid unrelated state via `shopkart:auth_expired`.
- Stale `shopkart_token` values in `localStorage` get sent to `/api/auth/login` or `/api/auth/register`, or persist in broken state after startup.
- Backend `400`/`401`/`409`/`5xx` errors or network timeouts render raw status strings, mask server outages as `"Invalid credentials"`, or linger after editing form inputs.

## Workflow Steps

1. **Audit `frontend/src/api/client.js` auth endpoint handling:**
   - Inspect `getHeaders()` and `apiRequest(endpoint, options)` in `frontend/src/api/client.js`:
     - **Strip/omit `Authorization` on public auth endpoints:** when `endpoint` is `/auth/login` or `/auth/register`, do not attach `Authorization: Bearer ${token}` from `localStorage.getItem('shopkart_token')`.
     - **Scope `401` session-expired eviction strictly to authenticated endpoints:** ensure `response.status === 401` on `/auth/login` or `/auth/register` does **not** dispatch `shopkart:auth_expired` or return `"session expired"` copy; reserve `localStorage` cleanup + `shopkart:auth_expired` for authenticated calls (`/auth/me`, `/cart`, `/orders`, `/seller`, `/admin`, etc.).
2. **Verify silent token cleanup during startup rehydration (`AuthContext.jsx`):**
   - Inspect `frontend/src/context/AuthContext.jsx` (`loadUser` effect calling `api.getMe()`):
     - If `shopkart_token` is present on startup and `api.getMe()` fails (`401`/`403` or invalid token), call `logout()` silently to clear `shopkart_token` and `shopkart_user` without emitting noisy `console.error` logs (currently `console.error('Failed to restore session:', err)`) or logging raw tokens/credentials.
3. **Normalize HTTP error codes (`400`, `401`, `409`, `5xx`, timeout) into crisp UI messages:**
   - Inspect error construction in `client.js` (`apiRequest`) and error rendering in `LoginModal.jsx`:
     - **`400` Validation / Bad Request:** extract field validation messages from `ApiResponse` (`data?.data` map from `MethodArgumentNotValidException` or `data?.message` from `BadRequestException`) into clear inline copy.
     - **`401` Unauthorized:** on `/auth/login`, normalize to `"Invalid email or password"` (do not show `"session expired"` or raw `"Authentication failed: Invalid credentials or session expired"`).
     - **`409` Conflict (or duplicate-email `400` from `/auth/register`):** display `"An account with this email already exists. Please log in instead."` without exposing internal DB constraint details.
     - **`5xx` / `502` / `408` / Network Error:** surface an explicit service/network availability message (e.g., `"Service temporarily unavailable. Please try again shortly."` or timeout notice)—never rewrite `5xx` or network failures as `"Invalid credentials"`.
4. **Auto-clear stale error banners in `LoginModal.jsx`:**
   - Inspect `handleFieldChange` and `switchMode` in `frontend/src/components/LoginModal.jsx`:
     - Ensure editing any input (`handleFieldChange`) clears the top-level `error` banner (`if (error) setError('');`) in addition to re-validating field-level `fieldErrors`.
     - Confirm `switchMode` (`login` <-> `register` <-> `seller_reg`) and modal open/close (`useEffect`) clear `error`, `fieldErrors`, and `touched`.
5. **Re-run frontend verification (`frontend/package.json` & `frontend/src/test/LoginModalVerification.test.mjs`):**
   - Run from repo root:
     ```powershell
     npm --prefix frontend run lint
     node --test frontend/src/test/*.mjs
     npm --prefix frontend run build
     ```

## Guardrails

- **Never mask `5xx` server errors or network/timeout outages as `"Invalid credentials"`** or `"Wrong password"`.
- **Never log plaintext passwords, credentials, or raw JWT tokens** (`shopkart_token`) via `console.log`/`warn`/`error`.
- **Preserve existing API contracts for non-auth endpoints:** keep `ApiResponse` `data?.data !== undefined ? data.data : data` unwrapping, `normalizeMediaPayload`, `Idempotency-Key` headers, `uploadSellerImage`, and `shopkart:auth_expired` for authenticated routes.

## Expected Output

A concise summary of changes and verified error-mapping matrix:

```markdown
| Scenario | Status | Client Behavior (`client.js` / `AuthContext.jsx`) | UI Message (`LoginModal.jsx`) |
|---|---|---|---|
| Wrong password on `/auth/login` | `401` | No `Authorization` header sent; no `auth_expired` event | `Invalid email or password` |
| Duplicate email on `/auth/register` | `409` / `400` | Preserves non-auth state | Clear duplicate-account prompt |
| Expired JWT on `/auth/me` or `/orders` | `401` | Clears `shopkart_token`, dispatches `shopkart:auth_expired` | Session expired / signed out |
| Backend down / 500 | `5xx` / Network | Surfaces error status | Service unavailable (never "Invalid credentials") |
```

Followed by pass results for `npm --prefix frontend run lint`, `node --test frontend/src/test/*.mjs`, and `npm --prefix frontend run build`.
