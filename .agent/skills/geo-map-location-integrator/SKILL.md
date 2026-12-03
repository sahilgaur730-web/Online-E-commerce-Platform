---
name: geo-map-location-integrator
description: >-
  Implement live GPS detection and an interactive map pin picker for ShopKart delivery addresses in
  frontend/src/pages/CheckoutPage.jsx and reusable map components: navigator.geolocation high-accuracy
  "Use My Current Location", automatic Google Maps JS API + Places/Geocoding via
  VITE_GOOGLE_MAPS_API_KEY with zero-key Leaflet + OpenStreetMap + Nominatim fallback, draggable
  doorstep pin, landmark search, and address auto-fill. Use when adding or debugging GPS or map
  location picking in ShopKart checkout.
---

# Geo Map Location Integrator

Add browser GPS location detection and an interactive doorstep pin-picker map to ShopKart's checkout delivery address form (`frontend/src/pages/CheckoutPage.jsx`) with automatic Google Maps support and a zero-API-key OpenStreetMap fallback.

## When to Use

- Adding `"Use My Current Location"` GPS detection and interactive map pin selection to `frontend/src/pages/CheckoutPage.jsx` (or extracting a reusable `frontend/src/components/LocationPickerMap.jsx`).
- Configuring optional Google Maps JavaScript API + Places/Geocoding via `VITE_GOOGLE_MAPS_API_KEY` alongside a seamless Leaflet + OpenStreetMap + Nominatim fallback.
- Debugging broken map marker assets under Vite 8 (`frontend/vite.config.js`), geolocation permission errors, or reverse-geocoding field population (`streetAddress`, `city`, `state`, `pincode`, `latitude`, `longitude`).

## Workflow Steps

1. **Document environment variable safely without hardcoding:**
   - Add `VITE_GOOGLE_MAPS_API_KEY=` (blank by default) with usage comments to `frontend/.env.example` (next to `VITE_API_URL=`).
   - Confirm `.env` and `.env.*` (with `!.env.example`) remain ignored in root `.gitignore` and `frontend/.gitignore`.
   - Read the key in frontend code strictly via `(import.meta.env?.VITE_GOOGLE_MAPS_API_KEY || '').trim()`.

2. **Implement `"Use My Current Location"` via `navigator.geolocation`:**
   - Check `navigator.geolocation` availability and `window.isSecureContext` (note `http://localhost:5173` is a secure context, while non-HTTPS LAN IPs are blocked by browsers).
   - Call `navigator.geolocation.getCurrentPosition(onSuccess, onError, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 })`.
   - Render an explicit loading state on the button (`"Detecting location..."`) and clean inline status/error banners (`role="alert"` / `role="status"`) covering:
     - `PERMISSION_DENIED` -> prompt user to enable location access or drop a pin manually on the map.
     - `POSITION_UNAVAILABLE` / `TIMEOUT` -> allow retry or manual search/pinning.
     - Unsupported browser / non-HTTPS origin -> explain gracefully without throwing.

3. **Build dual-provider interactive map component (`LocationPickerMap.jsx`):**
   - **Provider A (when `VITE_GOOGLE_MAPS_API_KEY` is non-empty):** dynamically inject the Google Maps JS script (`libraries=places`) once, render a draggable `Marker` / `AdvancedMarkerElement`, bind Places Autocomplete / Geocoder for landmark search, and reverse-geocode on drag/click/GPS lock. If script loading or auth fails (`gm_authFailure`), degrade cleanly to Provider B without crashing.
   - **Provider B (zero-API-key default via Leaflet + OpenStreetMap + Nominatim):**
     - Install `leaflet` in `frontend/package.json` (`npm --prefix frontend install leaflet`) and import `leaflet/dist/leaflet.css`.
     - Render OpenStreetMap tiles (`https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`) with proper OSM attribution and `invalidateSize()` when the map container expands/toggles.
     - Because `frontend/src/main.jsx` wraps `<App />` in React 19 `<StrictMode>`, always clean up the Leaflet instance (`map.remove()`) in the `useEffect` return hook so dev-mode double-mounting never throws `"Map container is already initialized"`.
     - Use a custom `L.divIcon` or explicitly imported Leaflet marker icon assets so Vite's asset bundler (`frontend/vite.config.js`) never produces broken 404 marker icons.
     - Support debounced landmark/area search via Nominatim (`/search?format=jsonv2&addressdetails=1&countrycodes=in&limit=5`) and reverse geocoding (`/reverse?format=jsonv2&addressdetails=1&lat=...&lon=...`) using `AbortController`.

4. **Wire doorstep pin, live address preview, and `"Confirm Location & Auto-Fill"`:**
   - Initialize the map pin from `editingAddress.latitude`/`longitude` when editing an existing map-pinned address; otherwise default to a sensible India/city center until GPS lock or search.
   - Update marker position on GPS lock, search result selection, map click, or `dragend`.
   - Display a live resolved address preview card (formatted street/area, city, state, PIN, and coordinates `lat, lng`).
   - On `"Confirm Location & Auto-Fill"`, populate `newAddress` fields (`streetAddress`, `city`, `state`, `pincode`, `latitude`, `longitude`, and optional `landmark`), clear stale validation errors on populated fields, and mark populated fields touched/valid.

5. **Verify frontend lint, unit tests, and Vite production build:**
   ```powershell
   npm --prefix frontend run lint
   node --test frontend/src/test/*.mjs
   npm --prefix frontend run build
   ```
   Confirm `frontend/src/test/CheckoutChallenge.test.mjs` and `frontend/src/test/M3EmpiricalVerification.test.mjs` pass (zero `alert`/`confirm`/`prompt` calls and zero arbitrary hex Tailwind classes like `bg-[#...]` in all `.jsx` files including `LocationPickerMap.jsx`).

## Guardrails

- **Never hardcode Google Maps API keys** in `CheckoutPage.jsx`, `LocationPickerMap.jsx`, `client.js`, or any committed file; only document `VITE_GOOGLE_MAPS_API_KEY=` in `frontend/.env.example` and keep `.env` gitignored.
- **Never use `window.alert()`, `confirm()`, or `prompt()` or throw uncaught errors** when geolocation is denied, timed out, offline, or non-HTTPS (`CheckoutChallenge.test.mjs` and `M3EmpiricalVerification.test.mjs` scan `.jsx` files and fail on native dialogs).
- **Never use arbitrary hex Tailwind classes** (`bg-[#...]`, `text-[#...]`, `border-[#...]`) in `LocationPickerMap.jsx` or `CheckoutPage.jsx` (`M3EmpiricalVerification.test.mjs` enforces ShopKart theme tokens from `frontend/src/index.css` across all `.jsx` files).
- **Ensure zero-key Leaflet fallback renders cleanly** without watermarks, billing overlays, broken marker PNGs, or unhandled Nominatim rate-limit/network errors.
- **Mind CSP boundaries:** `frontend/index.html` has no CSP tag, and Vite (`http://localhost:5173`) serves the SPA directly; however `backend/src/main/java/com/shopkart/config/SecurityConfig.java` defines `script-src 'self'` and `connect-src 'self'` on backend responses, so test both with and without `VITE_GOOGLE_MAPS_API_KEY` and adjust/proxy if serving behind a shared CSP.

## Expected Output

- Reusable map picker component (e.g. `frontend/src/components/LocationPickerMap.jsx`) integrated into `frontend/src/pages/CheckoutPage.jsx`.
- Updated `frontend/.env.example` documenting `VITE_GOOGLE_MAPS_API_KEY=`.
- Clean pass output from `npm --prefix frontend run lint`, `node --test frontend/src/test/*.mjs`, and `npm --prefix frontend run build`.
