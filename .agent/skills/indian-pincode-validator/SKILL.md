---
name: indian-pincode-validator
description: >-
  Implement real-time 6-digit Indian PIN code validation, debounced AbortController postal auto-fill,
  delivery serviceability badges, and 10-digit Indian mobile validation in
  frontend/src/pages/CheckoutPage.jsx (removing hardcoded Bengaluru/560103 defaults). Use when
  upgrading or debugging Indian PIN code lookup, City/State/Locality auto-fill, or address form
  validation in ShopKart.
---

# Indian PIN Code Validator

Upgrade `frontend/src/pages/CheckoutPage.jsx` so new delivery address forms start clean without hardcoded defaults, validate Indian PIN codes (`^[1-9]\d{5}$`) and mobile numbers (`^[6-9]\d{9}$`), auto-fill City/State/Locality suggestions via debounced `AbortController` lookup, and show inline delivery serviceability feedback.

## When to Use

- Removing hardcoded default values (`pincode: '560103'`, `city: 'Bengaluru'`, `state: 'Karnataka'`) from `newAddress` state in `frontend/src/pages/CheckoutPage.jsx`.
- Implementing debounced 6-digit Indian PIN lookup (`https://api.postalpincode.in/pincode/{pincode}` or optional Spring Boot proxy `GET /api/addresses/pincode/{pincode}`).
- Fixing race conditions on rapid PIN editing, tightening `validateAddressField` regexes, or rendering delivery serviceability & COD availability badges.

## Workflow Steps

1. **Remove hardcoded default location values in `CheckoutPage.jsx`:**
   - Reset `newAddress` initial state in `frontend/src/pages/CheckoutPage.jsx` from `'560103'` / `'Bengaluru'` / `'Karnataka'` to empty strings (`pincode: ''`, `city: ''`, `state: ''`, `landmark: ''`, `addressType: 'HOME'`, `latitude: null`, `longitude: null`).
   - Update `"Add New Address"` / `"Cancel"` / edit-reset helpers to reset back to clean empty defaults.

2. **Enforce strict Indian PIN & mobile validation rules:**
   - In `validateAddressField` (`CheckoutPage.jsx`):
     - `pincode`: require `^[1-9]\d{5}$` (6 digits, cannot start with `0`; update existing `/^\d{6}$/` check).
     - `phone`: enforce `^[6-9]\d{9}$` (10-digit Indian mobile starting with `6–9`), stripping non-digits on input (`replace(/\D/g, '').slice(0, 10)`).
   - Keep existing `aria-invalid`, `aria-describedby`, and inline `<AlertCircle>` error markup using ShopKart tokens (`text-rose-700`, `text-sk-green`).

3. **Implement debounced `AbortController` PIN lookup & auto-fill:**
   - Trigger lookup only when trimmed `pincode` matches `/^[1-9]\d{5}$/`, debounced by ~350ms inside `useEffect` (cancelling pending timer and `AbortController` on cleanup or new input).
   - Fetch `https://api.postalpincode.in/pincode/${pin}` (with a short timeout, e.g. 5000ms) or an authenticated Spring Boot proxy endpoint (`GET /api/addresses/pincode/{pincode}` under `SecurityConfig.java`'s `anyRequest().authenticated()` via `frontend/src/api/client.js`) if CORS/firewall issues require server-side relay.
   - Guard against stale race conditions by verifying the latest `pincode` ref/state still equals `pin` before applying results.
   - When `Status === 'Success'` and `PostOffice?.length > 0`:
     - Extract `District` (or `Block` fallback if `District === 'NA'`) -> populate `city` only if currently empty or previously PIN-auto-filled (never overwrite map-resolved or user-typed `city`/`state` when `"Confirm Location & Auto-Fill"` already populated them).
     - Extract `State` -> populate `state` with the same non-destructive guard.
     - Extract post-office `Name` list -> offer clickable/selectable **Locality / Area** chips or dropdown suggestions to append/fill `streetAddress` or `landmark` without overwriting text the user already typed.
   - When `Status === 'Error'` / empty `PostOffice`: display a crisp inline unserviceable/invalid-PIN message without wiping user-typed fields.
   - When network fails or times out: show a subtle non-blocking note (`"Auto-fill unavailable — please enter City & State manually"`) and let the user continue typing freely.

4. **Render inline delivery serviceability badge:**
   - For verified deliverable Indian PINs, render a compact badge near the PIN field using `frontend/src/index.css` theme tokens (`bg-sk-green-light text-sk-green` or `bg-blue-50 text-sk-navy`):
     - Deliverable status (e.g., `Delivery available to {City}, {State}`)
     - Estimated delivery window & COD availability indicator (e.g., `Est. delivery in 2–4 days • Cash on Delivery available`).

5. **Verify frontend checks:**
   ```powershell
   npm --prefix frontend run lint
   node --test frontend/src/test/*.mjs
   npm --prefix frontend run build
   ```
   Add or update a `.mjs` unit test under `frontend/src/test/` verifying PIN regex (`^[1-9]\d{5}$`), mobile regex (`^[6-9]\d{9}$`), and clean initial defaults in `CheckoutPage.jsx`.

## Guardrails

- **Never block checkout if `api.postalpincode.in` is down, slow, or blocked**—manual `city` and `state` input must always remain editable and validatable independently.
- **Never allow stale async responses to overwrite newer user input**—always abort previous requests via `AbortController` and verify the resolved PIN matches the active input value.
- **Never re-introduce hardcoded city/state/pincode defaults** into `newAddress` initial state.
- **Preserve `CheckoutChallenge.test.mjs` and `M3EmpiricalVerification.test.mjs` invariants:** keep zero `alert()`/`confirm()`/`prompt()` calls, zero arbitrary hex Tailwind classes (`bg-[#...]`), and retain the responsive grid class strings `grid grid-cols-1 sm:grid-cols-2 gap-3` and `grid grid-cols-1 sm:grid-cols-3 gap-3` in `CheckoutPage.jsx`.

## Expected Output

- Clean `CheckoutPage.jsx` address form defaults, strict `^[1-9]\d{5}$` and `^[6-9]\d{9}$` validation, debounced `AbortController` postal lookup with Locality suggestions, and inline serviceability badge.
- Passing `npm --prefix frontend run lint`, `node --test frontend/src/test/*.mjs`, and `npm --prefix frontend run build`.
