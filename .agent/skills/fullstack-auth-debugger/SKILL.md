---
name: fullstack-auth-debugger
description: >-
  Trace ShopKart Login and Signup failures end-to-end across React/Vite (LoginModal.jsx, AuthContext.jsx,
  frontend/src/api/client.js, frontend/vite.config.js) and Spring Boot (SecurityConfig.java,
  JwtAuthenticationFilter.java, AuthController.java, AuthService.java, PasswordEncoder, H2/PostgreSQL DB).
  Use when diagnosing 400/401/403/409/5xx auth bugs, payload mismatches, or lost accounts after restart.
---

# Full-Stack Auth Debugger

Trace Login and Signup requests end-to-end through the ShopKart Vite React frontend (`http://localhost:5173`) and Spring Boot backend (`http://localhost:8080`).

## When to Use

- Users cannot sign up (`POST /api/auth/register`) or log in (`POST /api/auth/login`), or sessions drop on reload (`GET /api/auth/me`).
- Auth fails with `400`, `401`, `403`, `409`, `502`, CORS errors, or accounts disappear after a backend restart.
- Suspected mismatches between `frontend/src/components/LoginModal.jsx`, `frontend/src/api/client.js`, and `backend/src/main/java/com/shopkart/controller/AuthController.java`.

## Workflow Steps

1. **Trace the frontend submission & API transport (`http://localhost:5173`):**
   - Inspect `frontend/src/components/LoginModal.jsx` (`handleSubmit`, modes `'login'`, `'register'`, `'seller_reg'`), `frontend/src/context/AuthContext.jsx` (`login`, `register`, `loadUser` via `api.getMe()`), and `frontend/package.json` (`vite`, `lint`, `build` scripts).
   - Inspect `frontend/src/api/client.js` (`BASE_URL`, `getHeaders`, `apiRequest`, `api.login`, `api.register`, `api.getMe`):
     - Verify `BASE_URL` resolves to `/api` in Vite dev or `${VITE_API_URL}/api` when configured, and check `frontend/vite.config.js` (`/api` proxy target `VITE_BACKEND_TARGET || 'http://localhost:8080'`).
     - Confirm whether stale `shopkart_token` in `localStorage` is being sent in `Authorization: Bearer ...` on `/auth/login` or `/auth/register`, or whether `401` handling incorrectly triggers `shopkart:auth_expired`.
2. **Verify request/response payload contracts:**
   - Compare frontend JSON bodies against backend DTOs:
     - `LoginRequest.java`: `{ email, password }` (`@NotBlank`, `@Email`).
     - `RegisterRequest.java`: `{ name, email, password, phone, role, storeName, storeDescription }` (`@Size(min = 6)` on `password`).
     - `AuthResponse.java` wrapped in `ApiResponse<AuthResponse>` (`{ success, message, data: { token, type, id, name, email, role, storeName } }`).
   - Confirm `apiRequest` unwraps `data?.data !== undefined ? data.data : data`.
3. **Inspect Spring Security filter chain & backend logs:**
   - Check `backend/src/main/java/com/shopkart/security/RateLimitingFilter.java` (`429` on `/api/auth/login` or `/api/auth/register`) and `JwtAuthenticationFilter.java` (check if a stale or deactivated-user `Authorization` header short-circuits auth routes before `AuthController`).
   - Check `backend/src/main/java/com/shopkart/config/SecurityConfig.java` (`permitAll()` on `/api/auth/login`, `/api/auth/register`, CORS `cors.allowed-origins` matching `http://localhost:5173`, `BCryptPasswordEncoder`, `DaoAuthenticationProvider`).
4. **Audit `AuthService.java`, email normalization, hashing, and roles:**
   - Check `backend/src/main/java/com/shopkart/service/AuthService.java` and `UserDetailsServiceImpl.java`:
     - **Email normalization:** verify `.trim().toLowerCase()` is applied consistently before *both* `userRepository.existsByEmail(...)` and `userRepository.save(...)` on registration (note `AuthService.register` throws `BadRequestException` / `400`, while DB unique constraint violations map to `409`), as well as during `authenticationManager.authenticate(...)` on login.
     - **Password hashing:** verify passwords are encoded exactly once with `BCryptPasswordEncoder` (`passwordEncoder.encode(...)` in `AuthService.register` and `DataInitializer.java`), never double-hashed or stored in plaintext.
     - **Default roles:** confirm `RegisterRequest` and `AuthService.register` default non-seller signups to `Role.BUYER` and block `Role.ADMIN`.
5. **Check database persistence & active Spring profile:**
   - Inspect `backend/pom.xml`, `backend/src/main/resources/application.yml`, `application-dev.yml`, `application-prod.yml`, `backend/src/test/resources/application.yml`, `application-test.yml`, and `backend/src/main/java/com/shopkart/init/DataInitializer.java` (`@Profile("(dev | test) & !prod")`).
   - Flag if `application-dev.yml` uses ephemeral `jdbc:h2:mem:shopkartdb` (which wipes newly registered accounts on every backend restart) or if the backend was started without `"-Dspring-boot.run.profiles=dev"` (for `spring-boot:run` in PowerShell) or `--spring.profiles.active=dev` (for JAR execution).
6. **Verify fixes with real tests:**
   - Backend (from `backend/`): `Push-Location backend; mvn test jacoco:report; Pop-Location` (or `.\mvnw.cmd -B clean verify`).
   - Frontend: `npm --prefix frontend run lint`, `node --test frontend/src/test/*.mjs`, `npm --prefix frontend run build`.

## Guardrails

- **Always inspect actual browser Network request/response payloads, status codes, and Spring Boot console logs** before proposing or applying fixes.
- **Never hardcode credential bypasses**, skip `PasswordEncoder` verification, or disable Spring Security / JWT checks to make login appear functional.
- **Never skip tests or Checkstyle** (`backend/checkstyle.xml`) when validating backend fixes.

## Expected Output

A concise end-to-end diagnostic trace and fix summary:

```markdown
| Layer | File / Endpoint | Observed Behavior | Root Cause & Fix |
|---|---|---|---|
| Frontend Client | `frontend/src/api/client.js` | ... | ... |
| Backend Filter / Service | `AuthService.java` / `JwtAuthenticationFilter.java` | ... | ... |
| Persistence / Profile | `application-dev.yml` | ... | ... |
```

Followed by the exact verification command results (`mvn test jacoco:report`, `npm --prefix frontend run lint`, `node --test frontend/src/test/*.mjs`, `npm --prefix frontend run build`).
