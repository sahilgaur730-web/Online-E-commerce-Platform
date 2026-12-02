---
name: java-security-auditor
description: >-
  Audit and harden Java and Spring Boot applications at the code and configuration level, covering Spring Security 6 filter chains, JWT validation, profile-gated endpoint lockdown, HMAC webhook verification, injection sinks, and secret externalization. Use when reviewing or fixing Spring Boot auth, payment callbacks, file uploads, or production security configs.
---

# Java Security Auditor

Perform code- and configuration-level security audits for Java and Spring Boot services, isolating concrete defects in authentication, authorization, cryptography, input handling, and production property bindings.

## Use this skill when

- Auditing `SecurityFilterChain`, `OncePerRequestFilter` JWT filters, `@PreAuthorize`, CORS, or CSRF settings in Spring Security 6.
- Verifying non-dev profile lockdowns (`/swagger-ui/**`, `/v3/api-docs/**`, `/actuator/**`, `/h2-console/**`) and `@Profile` gating on data seeders.
- Reviewing payment or webhook HMAC-SHA256 signature verification, replay protection, or mock-mode guards.
- Checking JPA/JDBC queries, multipart file uploads, error responses, and `application*.yml` / `.env.example` secret bindings.

## Do not use this skill when

- Conducting org-wide compliance audits (GDPR, SOC 2, PCI-DSS), STRIDE threat modeling, or cloud IAM posture reviews — use `security-auditor`.
- Orchestrating WAF, Vault, SIEM, or multi-layer infrastructure hardening — use `security-scanning-security-hardening`.
- Writing automated MockMvc security or HMAC callback test suites — pair with `java-integration-tester`.
- Upgrading vulnerable Maven dependencies or running CVEs/BOM checks — pair with `maven-build-modernizer`.

## Instructions

### 1. Filter Chain, CORS, and Endpoint Lockdown

1. Confirm REST APIs configure `SessionCreationPolicy.STATELESS`, register a `401` `AuthenticationEntryPoint`, and reject disabled accounts (`!userDetails.isEnabled()`) with `403`.
2. Permit `/swagger-ui/**`, `/swagger-ui.html`, `/v3/api-docs/**`, `/actuator/**`, and `/h2-console/**` only when `dev` is active; enforce `.denyAll()` for non-dev profiles and gate seeders with `@Profile({"dev", "test"})`.
3. Inspect `CorsConfigurationSource`:
   - Reject wildcard `"*"` origins whenever `allowCredentials(true)` is enabled.
   - Enumerate explicit HTTP methods and allowed headers (`Authorization`, `Content-Type`, `Idempotency-Key`).
4. Verify route matchers (`hasRole`, `hasAnyRole`) and `@EnableMethodSecurity` (`@PreAuthorize`) are backed by service-layer ownership checks (`userId == principal.getId()`) to prevent BOLA.
5. Check public authentication (`/api/auth/login`) and webhook routes for rate-limiting or brute-force throttling; flag missing controls.

### 2. Authentication, JWT, and Password Hygiene

1. Require `BCryptPasswordEncoder` (or stronger adaptive hashing) and reject `NoOpPasswordEncoder`, MD5, or SHA-1 hashes.
2. Enforce >= 256-bit (32+ byte) secret validation at startup (`@PostConstruct` or `EnvironmentAware`) for HMAC-signed JWTs (`jjwt 0.12.x`), rejecting hardcoded defaults in `prod`.
3. Pin JWT verification keys and algorithms, enforce expiration checks, and keep tokens, passwords, and PII out of SLF4J logs.
4. Note client storage tradeoffs: Bearer JWTs in `localStorage` require strict XSS/CSP controls and short expirations.

### 3. Injection, Upload, and Payment Webhook Integrity

1. **Query parameterization**: Audit JPA `@Query` and raw JDBC (`java.sql.*` / `JdbcTemplate`) for string concatenation; require bound parameters (`PreparedStatement` placeholders or named `:param` queries).
2. **Validation & error leakage**: Enforce `@Valid` (`@NotBlank`, `@Min`, `@Size`) on controller DTOs and `server.error.include-stacktrace: never`.
3. **Timing-safe webhook HMAC**:
   - Compare signatures with `MessageDigest.isEqual(expectedBytes, actualBytes)` (never `String.equals`).
   - Persist webhook event IDs / idempotency keys to reject replays and disable mock payment modes in `prod`.
4. **Upload hardening**:
   - Enforce max upload size caps and an explicit extension allowlist regex.
   - Validate MIME type plus magic bytes (especially for `application/octet-stream`).
   - Generate UUID filenames and verify `targetPath.normalize().startsWith(targetDir)`.

### 4. Configuration and Secret Externalization

1. Verify `application.yml`, `application-*.yml`, and `.env.example` bind DB, JWT, Redis, CORS, and gateway keys via `${ENV_VAR}` with fail-fast startup in `prod`.
2. Confirm `spring.h2.console.enabled: false` and `spring.jpa.show-sql: false` in production profiles.

### ShopKart Stack Conventions

- **Auth & Security (`backend/src/main/java/com/shopkart/`)**:
  - `config/SecurityConfig.java`: `STATELESS`, CORS origin filter rejecting `"*"` wildcards and allowing `Idempotency-Key`/`X-Idempotency-Key`, `.denyAll()` on Swagger/H2/Actuator when `!dev`, `/api/admin/**` (`ADMIN`), `/api/seller/**` (`SELLER`, `ADMIN`).
  - `config/properties/JwtProperties.java`: enforces >= 32-char secret; `init/DataInitializer.java`: `@Profile({"dev", "test"})`.
- **Gateway, Uploads & JDBC**:
  - `service/PaymentService.java`: `isMockMode()` restricted to `dev`/`test` & `!prod`, `MessageDigest.isEqual` HMAC-SHA256, `WebhookEvent` deduplication.
  - `service/FileUploadService.java`: 10MB cap, magic-byte check on `application/octet-stream`, UUID filename.
  - `repository/jdbc/SalesAnalyticsJdbcDao.java`: parameterized `PreparedStatement` queries.
- **Verified ShopKart Gaps to Flag**: Backend lacks rate limiting on `/api/auth/login` and `/api/payments/webhook`; `frontend/src/api/client.js` stores JWT in `localStorage` (`shopkart_token`).

## Safety

- Never commit real credentials, JWT signing keys, or webhook secrets into `application*.yml`, tests, or `.env.example`.
- Never relax `.denyAll()` rules or enable `payment.mock-enabled: true` in `application-prod.yml` to bypass failing checks.

## Verification

1. Inspect codebase for unsafe sinks (`permitAll()`, `String.equals` on signatures, raw SQL concatenation, hardcoded secrets).
2. Run targeted Spring Security and gateway tests:
   ```bash
   ./mvnw -f backend/pom.xml -B test -Dtest="*Security*Tests,*Gateway*Tests"
   ```
3. Confirm `prod` profile tests reject `/swagger-ui/**`, `/v3/api-docs/**`, `/actuator/**`, and `/h2-console/**` with `401`/`403` and reject tampered HMAC payloads. Pass criterion: exit code `0` with zero skipped security assertions.

## Related Skills

- `security-auditor` — Org-level compliance, STRIDE threat modeling, and cloud IAM audits.
- `security-scanning-security-hardening` — WAF, Vault, SIEM, and cross-stack security orchestration.
- `code-review-ai-ai-review` — Automated CodeQL/Semgrep static analysis PR gates.
- `java-integration-tester` — Authoring `@ActiveProfiles("prod")` MockMvc and HMAC callback verification tests.
- `maven-build-modernizer` — Upgrading dependencies flagged for CVEs.
