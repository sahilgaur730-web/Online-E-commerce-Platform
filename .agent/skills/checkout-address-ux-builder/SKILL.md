---
name: checkout-address-ux-builder
description: >-
  Upgrade ShopKart checkout Step 1 delivery address UX in frontend/src/pages/CheckoutPage.jsx:
  standardize stepper labels (DELIVERY ADDRESS, PAYMENT, CONFIRM), selectable saved-address cards
  with HOME/WORK/OTHER pills, formatted 10-digit mobile numbers, "Map Pinned" badge, inline
  Edit/Delete controls, collapsible "+ Add a New Address" form with Address Type selector and
  optional Landmark field, and guarded "PROCEED TO PAYMENT" CTA. Use when refining checkout Step 1
  address UI/UX.
---

# Checkout Address UX Builder

Elevate Step 1 of `frontend/src/pages/CheckoutPage.jsx` to production e-commerce polish while preserving ShopKart's Tailwind v4 design tokens (`frontend/src/index.css`), `client.js` API contracts, and accessibility standards.

## When to Use

- Standardizing the 3-step checkout stepper (`DELIVERY ADDRESS`, `PAYMENT`, `CONFIRM`) in `frontend/src/pages/CheckoutPage.jsx`.
- Adding **Edit** / **Delete** actions, `HOME` / `WORK` / `OTHER` tag pills, formatted mobile numbers, or `"Map Pinned"` coordinate badges to saved address cards.
- Collapsing/expanding the `"Add a New Delivery Address"` form cleanly, adding `Address Type` and optional `Landmark` inputs, or guarding `"PROCEED TO PAYMENT"`.

## Workflow Steps

1. **Standardize the 3-step checkout stepper (`CheckoutPage.jsx`):**
   - Update stepper labels in `frontend/src/pages/CheckoutPage.jsx` to `DELIVERY ADDRESS`, `PAYMENT`, and `CONFIRM` (avoiding awkward `"Address Delivery"` ordering on wider viewports while keeping compact mobile responsiveness at `375px`).
   - Preserve clickable navigation back to Step 1 (`setActiveStep(1)`) when on Step 2, and clean color progression (`bg-sk-navy`, `bg-sk-green`, `text-sk-muted`).

2. **Upgrade saved address cards (`addresses` list):**
   - Render each address from `api.getAddresses()` with:
     - Accessible radio selection (`type="radio"`, `name="address"`, keyboard-focusable ring, clear active highlight `bg-blue-50/70 border-sk-navy`).
     - Name, `HOME` / `WORK` / `OTHER` pill badge, optional `DEFAULT` tag if `addr.default`, and formatted 10-digit mobile number (e.g., `+91 98765 43210` or `98765 43210`).
     - Optional `"Map Pinned"` badge (`MapPin` icon from `lucide-react` in `bg-sk-green-light text-sk-green`) whenever `addr.latitude != null && addr.longitude != null`.
     - Full formatted address including `addr.landmark` (if present), `city`, `state`, and `pincode`.
     - Inline **Edit** and **Delete** `<button type="button">` controls that stop propagation (`e.stopPropagation()`) or sit outside the `<label>` click target so clicking Edit/Delete never accidentally toggles the wrong radio or breaks `<label>` semantics:
       - **Edit:** pre-populates the address form with the selected address (`editingAddressId`), expands the form, and submits via `api.updateAddress(editingAddressId, payload)`.
       - **Delete:** confirms via `ConfirmModal` (reusing `frontend/src/components/ConfirmModal.jsx` as in `ProfilePage.jsx`) or inline two-step confirmation, calls `api.deleteAddress(addr.id)`, updates `addresses`, and reassigns `selectedAddressId` cleanly if the active address was deleted.

3. **Build collapsible Add/Edit address form with `Landmark` & `Address Type`:**
   - Default `showNewAddressForm` to `false` when `addresses.length > 0`, and auto-expand (`setShowNewAddressForm(true)`) whenever `loadAddresses()` returns `0` addresses, after deleting the last saved address, or when editing an address.
   - Render `"+ Add a New Address"` toggle button (`type="button"`) when collapsed.
   - Include:
     - Optional `Landmark` input (`id="checkout-landmark"`, `placeholder="e.g. Near Apollo Hospital / Metro Gate 2"`).
     - Accessible `Address Type` segmented radio/button group (`HOME`, `WORK`, `OTHER`) synced with `newAddress.addressType` (also update `Address.addressType` in `frontend/src/types/schema.ts` if maintaining TS types).
     - Optional `"Make this my default address"` checkbox (`isDefault`).
     - Note `"* Required fields"` instead of `"All fields required"` since `Landmark` is optional.

4. **Guard `"PROCEED TO PAYMENT"` CTA:**
   - Disable the `"PROCEED TO PAYMENT"` button (`disabled={!selectedAddressId || showNewAddressForm}`) with clear visual disabled styling (`disabled:opacity-50 disabled:cursor-not-allowed`) and helper hint when no saved address is selected or while the add/edit form is still open/unsaved.

5. **Verify lint, tests, and build:**
   ```powershell
   npm --prefix frontend run lint
   node --test frontend/src/test/*.mjs
   npm --prefix frontend run build
   ```

## Guardrails

- **Preserve `frontend/src/api/client.js` contracts** (`api.getAddresses`, `api.addAddress`, `api.updateAddress`, `api.deleteAddress`, `api.createOrder`) and `ApiResponse` unwrapping.
- **Do not break `CheckoutChallenge.test.mjs`, `CheckoutRenderChallenge.test.mjs`, or `M3EmpiricalVerification.test.mjs`:**
  - Keep the payment processing overlay (`aria-busy="true"`), synchronous `if (isSubmitting) return;` guards, payment failure `alertdialog` modal, `clearCart()` placement, and all 7 payment input `aria-invalid`/`aria-describedby` attributes intact.
  - Keep `bg-sk-muted` on inactive stepper circles (never `bg-gray-400`), zero arbitrary hex classes (`bg-[#...]`), zero native `alert()`/`confirm()`/`prompt()` calls, and preserve the responsive grid classes `grid grid-cols-1 lg:grid-cols-12 gap-6 items-start`, `lg:col-span-8`, `lg:col-span-4`, `grid grid-cols-1 sm:grid-cols-2 gap-3`, and `grid grid-cols-1 sm:grid-cols-3 gap-3` in `CheckoutPage.jsx`.
- **Maintain WCAG 2.1 AA accessibility & responsive layout:** every input must have `<label htmlFor>`, `aria-invalid`, and `aria-describedby` on error; interactive buttons must be native `<button type="button">` (never nested inside `<label>`); zero horizontal overflow at `375px`, `768px`, and `1440px`.

## Expected Output

- Upgraded Step 1 address list, Edit/Delete actions, `"Map Pinned"` badge, collapsible Add/Edit form with `Landmark` + `Address Type`, standardized stepper, and guarded `"PROCEED TO PAYMENT"` CTA in `frontend/src/pages/CheckoutPage.jsx`.
- Passing `npm --prefix frontend run lint`, `node --test frontend/src/test/*.mjs`, and `npm --prefix frontend run build`.
