---
name: spring-security-jwt-doctor
description: >-
  Audit and fix ShopKart Spring Boot authentication, JWT filter, and SecurityConfig.java rules:
  permitAll auth & OPTIONS preflight routes, skip JWT parsing on /api/auth/login and /api/auth/register,
  BCryptPasswordEncoder, CORS, ROLE_ vs enum naming, 400/401/409 JSON errors, persistent dev DB,
  and mvn test jacoco:report verification. Use when modifying backend/src/main/java/com/shopkart/security/
  or SecurityConfig.java.
---

# Spring Security & JWT Doctor

Audit and harden ShopKart's Spring Boot 3.3 / Spring Security 6 authentication pipeline, JWT validation (`jjwt 0.12.6`), error responses, and database profile isolation.

## When to Use

- Fixing `SecurityConfig.java`, `JwtAuthenticationFilter.java`, `JwtUtils.java`, `AuthController.java`, `AuthService.java`, or `GlobalExceptionHandler.java`.
- Resolving unexpected `401`/`403` errors on `/api/auth/login` or `/api/auth/register`, CORS preflight failures from `http://localhost:5173`, or inconsistent `400`/`401`/`409` JSON error payloads.
- Switching dev persistence from ephemeral H2 memory to persistent storage while keeping test profiles isolated.

## Workflow Steps

1. **Audit `SecurityFilterChain` & preflight permissions (`SecurityConfig.java`):**
   - Inspect `backend/src/main/java/com/shopkart/config/SecurityConfig.java`:
     - Confirm `/api/auth/login` and `/api/auth/register` are explicitly `permitAll()` (and `HttpMethod.OPTIONS, "/**"` is permitted so CORS preflight never hits `authenticationEntryPoint`).
     - Confirm `corsConfigurationSource()` reads `cors.allowed-origins` (`http://localhost:5173,http://localhost:3000` in `application-dev.yml`), disallows wildcard `*` with `allowCredentials(true)`, and allows `Authorization`, `Content-Type`, `Idempotency-Key`.
     - Confirm protected routes remain locked (`hasRole("ADMIN")` on `/api/admin/**`, `hasAnyRole("SELLER", "ADMIN")` on `/api/seller/**`, `anyRequest().authenticated()`, and `prod` denials for `/h2-console/**`, `/swagger-ui/**`, `/actuator/**`).
2. **Harden `JwtAuthenticationFilter.java` on public auth routes:**
   - Inspect `backend/src/main/java/com/shopkart/security/JwtAuthenticationFilter.java`.
   - Ensure `shouldNotFilter(HttpServletRequest request)` (or early filter bypass) ignores `Authorization` headers on `POST /api/auth/login` and `POST /api/auth/register` so a stale, expired, or deactivated-user token from `localStorage` cannot short-circuit login/signup with `401` or `403`.
   - Verify `JwtUtils.java` enforces a >= 32-char HMAC key (`JWT_SECRET`) and logs invalid/expired JWTs at `WARN` without crashing the filter chain.
3. **Verify `BCryptPasswordEncoder`, role naming, and email normalization:**
   - Confirm `SecurityConfig.passwordEncoder()` returns `BCryptPasswordEncoder`, wired into `DaoAuthenticationProvider` and `AuthService`.
   - Verify consistent role mapping across `Role.java` (`BUYER`, `SELLER`, `ADMIN`), `UserPrincipal.create()` (`new SimpleGrantedAuthority("ROLE_" + user.getRole().name())`), and `SecurityConfig` (`.hasRole("ADMIN")` / `.hasAnyRole("SELLER", "ADMIN")`, which auto-prefix `ROLE_`).
   - Confirm `AuthService.register()` and `AuthService.login()` normalize emails with `.trim().toLowerCase()` before repository lookups (`existsByEmail` / `findByEmail`).
4. **Verify clean JSON error responses (`400`, `401`, `409`):**
   - Inspect `backend/src/main/java/com/shopkart/exception/GlobalExceptionHandler.java` and `SecurityConfig.exceptionHandling`:
     - `400`: `MethodArgumentNotValidException` / `BadRequestException` returning `ApiResponse` (note `AuthService.register` throws `BadRequestException` on duplicate email and existing tests `AuthAndCatalogTests` / `ControllerContractAndRbacTests` assert `BadRequestException` / `400`; keep that contract intact unless tests are intentionally updated alongside it).
     - `401`: `AuthenticationException` / `BadCredentialsException` and `authenticationEntryPoint` returning generic JSON `ApiResponse` without stack traces or user-enumeration leaks.
     - `409`: `DataIntegrityViolationException` (e.g., concurrent duplicate registration race) returning clean `409 Conflict` JSON without exposing raw SQL constraint messages.
   - Confirm `backend/src/main/resources/application.yml` keeps `server.error.include-stacktrace: never`, `include-message: never`, and `include-exception: false`.
5. **Check persistent dev DB vs. isolated test profiles:**
   - In `backend/src/main/resources/application-dev.yml`, verify whether `spring.datasource.url` uses ephemeral `jdbc:h2:mem:shopkartdb` vs. persistent file-based H2 (`jdbc:h2:file:./data/shopkartdb;MODE=PostgreSQL;AUTO_SERVER=TRUE`) or PostgreSQL (`DB_URL`) with Flyway (`backend/src/main/resources/db/migration/V1__init_schema.sql`..`V4__*.sql`).
   - Confirm `backend/src/test/resources/application.yml` and `application-test.yml` remain strictly isolated in-memory (`jdbc:h2:mem:shopkarttestdb`) with deterministic test properties.
6. **Re-run backend verification suite & JaCoCo (`backend/pom.xml`):**
   - Execute from `backend/`:
     ```powershell
     Push-Location backend
     mvn test jacoco:report
     Pop-Location
     ```
     (Or full verify via `.\mvnw.cmd -B clean verify` from repo root.)
   - Confirm `backend/checkstyle.xml` passes, all JUnit 5 tests (`AuthAndCatalogTests.java`, `ControllerContractAndRbacTests.java`, `M1SecurityHardeningTests.java`, `SecurityRemediationTests.java`) pass, and `backend/target/site/jacoco/index.html` is freshly updated.

## Guardrails

- **Never open protected endpoints with `permitAll()`** (`/api/auth/me`, `/api/auth/profile`, `/api/cart/**`, `/api/orders/**`, `/api/seller/**`, `/api/admin/**`).
- **Never skip or weaken JUnit tests** (`-DskipTests`, `-Dmaven.test.skip=true`, `-Dcheckstyle.skip=true`) or alter assertions in `AuthAndCatalogTests.java` / `M1SecurityHardeningTests.java` to force green builds.
- **Never leak stack traces, SQL errors, or user-enumeration details** (e.g., distinguishing `"user not found"` vs. `"wrong password"`) in `401` responses.

## Expected Output

A structured backend security & test report covering:
- Audited findings and exact edits across `SecurityConfig.java`, `JwtAuthenticationFilter.java`, `AuthService.java`, `GlobalExceptionHandler.java`, and `application-dev.yml`.
- Confirmation of `mvn test jacoco:report` pass counts, Checkstyle status, and `backend/target/site/jacoco/index.html` timestamp.
