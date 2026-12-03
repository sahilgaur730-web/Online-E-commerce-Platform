---
name: e2e-checkout-geo-tester
description: >-
  Run automated live-browser E2E verification of ShopKart's checkout delivery address, Indian PIN
  code auto-fill, GPS/map pin picker, and payment step transition at http://localhost:5173 using
  Antigravity's browser tool (or Playwright if installed). Use when validating the checkout address
  and map flow end-to-end across desktop and mobile viewports.
---

# E2E Checkout Geo Tester

Execute end-to-end browser verification of ShopKart's Step 1 delivery address, Indian PIN lookup, GPS/map pin picker, address CRUD, and Step 2 payment transition against `http://localhost:5173` and `http://localhost:8080`.

## When to Use

- Verifying checkout Step 1 (`DELIVERY ADDRESS`) after implementing or modifying GPS/map picking, Indian PIN auto-fill, saved-address UX, or backend `Address` coordinate persistence.
- Auditing desktop (`1440x900`) and mobile (`375x812`) checkout layout, map tile loading, CORS/console cleanliness, and zero `5xx` API responses.

## Workflow Steps

1. **Confirm live frontend and backend availability:**
   - Check `http://localhost:5173` (Vite dev server) and `http://localhost:8080/api/products` (Spring Boot backend with `dev` profile).
   - If unreachable, start or report:
     - Backend: `.\mvnw.cmd -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=dev`
     - Frontend: `npm --prefix frontend run dev`
   - Use Antigravity's browser tool as primary runner (Playwright is not installed in `frontend/package.json`; use Playwright only if installed locally).

2. **Authenticate and reach Checkout Step 1 (`DELIVERY ADDRESS`):**
   - Open `http://localhost:5173`, open `LoginModal.jsx`, and sign in using the dev-mode 1-Click `Buyer` demo account (`buyer@shopkart.com`) or a newly registered buyer.
   - Add an in-stock product to the cart and navigate to the Cart -> Checkout page (`CheckoutPage.jsx`).
   - Verify stepper renders `DELIVERY ADDRESS`, `PAYMENT`, and `CONFIRM`, and saved addresses (if any) render cleanly while the add-address form is collapsed behind `"+ Add a New Address"`.

3. **Test real Indian PIN code lookup & validation:**
   - Expand `"+ Add a New Address"` and verify PIN/City/State inputs start empty (no hardcoded defaults).
   - Enter `201310`: wait for debounced lookup and assert City/District (`Gautam Buddha Nagar` / Greater Noida), State (`Uttar Pradesh`), Locality suggestions, and positive serviceability badge appear.
   - Quickly edit to `110001`: assert stale `201310` response does not overwrite `110001` results (`New Delhi` / `Delhi`).
   - Test a regex-invalid PIN (`000000` -> immediate client-side `^[1-9]\d{5}$` validation error without API call), an unserviceable/non-existent PIN (`999999` -> postal API `Status: "Error"` inline warning without wiping typed fields), and an invalid mobile (`1234567890` -> `^[6-9]\d{9}$` error) to confirm crisp inline validation without blocking manual recovery or emitting `5xx` errors.

4. **Test `"Use My Current Location"`, map pin drag/click, and reverse-geocoding auto-fill:**
   - Verify map tiles (Leaflet/OSM or Google Maps) load cleanly with zero CORS errors, zero broken tile/icon images (`naturalWidth === 0`), and zero watermarks.
   - Test `"Use My Current Location"` with mocked browser geolocation permissions/coordinates (e.g. `28.6139, 77.2090`) where supported, and also test denied geolocation permission to confirm inline error handling without `alert()` or crash.
   - Click on the map or drag the doorstep pin marker (and test landmark/area search), verify live resolved address preview updates, and click `"Confirm Location & Auto-Fill"` to populate `streetAddress`, `city`, `state`, `pincode`, and coordinates.

5. **Test address CRUD (`HOME`/`WORK`/`OTHER`), reload persistence, and Step 2 transition:**
   - Fill `fullName`, valid 10-digit `phone`, optional `landmark`, select `WORK` (or `HOME`) address type, and submit (`POST /api/addresses` -> `200`).
   - Verify the newly saved card displays the chosen tag pill, `"Map Pinned"` badge, formatted phone, and is auto-selected.
   - Click **Edit** on the saved card, update a field (e.g., landmark), save (`PUT /api/addresses/{id}` -> `200`), and reload the page to confirm persistence from the backend DB.
   - Verify `"PROCEED TO PAYMENT"` is disabled whenever no valid address is selected (or while form is open) and enables once a saved address is selected; click `"PROCEED TO PAYMENT"` and verify smooth transition to Step 2 (`PAYMENT`).

6. **Audit responsive viewports, console logs, and network status:**
   - Check Desktop (`1440x900`) and Mobile (`375x812`): assert `document.documentElement.scrollWidth <= window.innerWidth` (zero horizontal overflow) and clean alignment of map container, address cards, Edit/Delete buttons, and stepper.
   - Inspect all browser console messages and network responses: require zero uncaught console errors, zero `pageerror`, zero broken map tiles/CORS errors, and zero `5xx` API responses.

## Guardrails

- **Immediate failure gate:** fail verification immediately on any uncaught console error, `pageerror`, broken map tile/CORS error, horizontal layout overflow, or `5xx` API failure.
- **Screenshot defects:** always capture and save a screenshot of any visual, map-tile, or functional defect for debugging before reporting.
- **No fabricated passes:** if `http://localhost:5173` or `http://localhost:8080` is down, report `BLOCKED` / `FAIL` rather than assuming success.

## Expected Output

A structured E2E verification table:

```markdown
| Check | Viewport / Input | Status | Details / Screenshot |
|---|---|---|---|
| PIN Lookup & Serviceability (`201310`, `110001`) | 1440x900 | PASS / FAIL | ... |
| GPS Location & Denied-Permission Fallback | 1440x900 | PASS / FAIL | ... |
| Map Tiles, Pin Drag & Auto-Fill | 1440x900 | PASS / FAIL | ... |
| Address Save, Edit, Select & Step 2 Transition | 1440x900 | PASS / FAIL | ... |
| Responsive Layout & Console/5xx Cleanliness | 1440x900, 375x812 | PASS / FAIL | ... |
```
