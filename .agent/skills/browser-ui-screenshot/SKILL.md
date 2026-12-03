---
name: browser-ui-screenshot
description: >-
  Verify the ShopKart Vite frontend is running at http://localhost:5173, navigate key application
  views after network and React hydration settle, capture clean desktop and responsive screenshots
  into docs/screenshots/, and embed relative Markdown image links into README.md. Use when
  populating or refreshing UI/UX screenshots in README.md.
---

# Browser UI Screenshot Capture

Capture verified, hydrated screenshots of the live ShopKart UI from `http://localhost:5173` into `docs/screenshots/` and wire relative Markdown image links into `README.md`.

## When to Use

- Replacing the placeholder screenshot comments in `README.md` (`## 🖼 UI/UX Screenshots`).
- Refreshing UI/UX screenshots after frontend styling or layout changes in `frontend/src/`.
- Visually documenting desktop (`1280px+`), mobile (`375px`), checkout, and seller/admin views.

## Workflow Steps

1. **Verify frontend and backend reachability first:**
   - Check `http://localhost:5173` (`frontend/vite.config.js` configures `server.port: 5173` and proxies `/api` and `/uploads` to `VITE_BACKEND_TARGET || http://localhost:8080`).
   - Check both `http://localhost:8080/api/products` and `http://localhost:5173/api/products` (note: `HomePage.jsx` and `CatalogPage.jsx` silently fall back to local `frontend/src/data/fallbackProducts.js` when the backend is unreachable, so API reachability must be verified explicitly before capturing).
   - If either server is down, stop and report the exact startup commands:
     - Backend (`dev` profile): `.\mvnw.cmd -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=dev` *(Linux/macOS: `./mvnw -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=dev`)*
     - Frontend: `npm --prefix frontend run dev`
2. **Navigate key ShopKart views via browser subagent (or Playwright if installed):**
   Note: `frontend/src/App.jsx` switches views via React state (`currentView`: `home`, `catalog`, `product`, `cart`, `checkout`, `orders`, `order_detail`, `wishlist`, `profile`, `seller`, `admin`) rather than URL paths, so navigate by clicking UI controls (and signing in via `LoginModal` quick demo buttons or dev seeded accounts from `DataInitializer.java` when capturing checkout/seller/admin views).
   Target captures for `README.md`:
   - `docs/screenshots/desktop-home.png` — Desktop (`1440x900` or `1280x800`) Home / Catalog storefront
   - `docs/screenshots/mobile-responsive.png` — Mobile (`375x812`) or Tablet (`768x1024`) responsive view
   - `docs/screenshots/checkout-payment.png` — Checkout page showing GST breakdown & payment method flow
   - `docs/screenshots/admin-seller-dashboard.png` — Seller Portal or Admin Dashboard analytics view
3. **Wait for network and UI hydration:**
   - Wait for `/api/deals/active`, `/api/products/featured`, `/api/products/top-offers`, `/api/categories`, and `/api/products` requests to return `200` (not `fallbackProducts.js` fallback).
   - Confirm zero loading spinners, zero blank root containers, zero error toasts/banners, and loaded product images (`complete && naturalWidth > 0`) before capturing.
4. **Save and inspect captures:**
   Ensure `docs/screenshots/` exists, save each PNG, and visually inspect the saved image files before updating documentation.
5. **Embed relative Markdown links in `README.md`:**
   Update `## 🖼 UI/UX Screenshots` in `README.md` to use verified relative links such as `![Desktop Storefront](docs/screenshots/desktop-home.png)` and remove the `<!-- Placeholder: ... -->` comments.

## Guardrails

- **Abort on failure:** If `http://localhost:5173` or `/api` fails to load, renders a blank page, or shows an error state, abort screenshot embedding immediately.
- **No broken links or artifacts:** Delete any partial/broken captures and remove broken image links from `README.md` rather than saving broken screenshots.
- **Do not kill unrelated processes** running on the workstation.

## Expected Output

- Validated PNG screenshots in `docs/screenshots/` (`desktop-home.png`, `mobile-responsive.png`, `checkout-payment.png`, `admin-seller-dashboard.png`).
- Updated `## 🖼 UI/UX Screenshots` section in `README.md` with working relative Markdown image links (or an explicit abort notice with startup commands if servers were unavailable).
