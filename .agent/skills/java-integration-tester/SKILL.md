---
name: java-integration-tester
description: >-
  Author and execute JUnit 5 and Spring Boot integration, MockMvc contract, security-profile lockdown, HMAC webhook signature, Flyway/PostgreSQL parity, and multithreaded optimistic-lock concurrency tests. Use when verifying Spring Boot REST APIs, database migrations, payment callbacks, production profile lockdowns, or concurrent checkout safety.
---

# Java Integration Tester

Design and run deterministic JUnit 5 and Spring Boot 3.x integration tests covering HTTP contracts, profile-specific security lockdowns, webhook cryptography, Flyway/PostgreSQL parity, and concurrent database transactions.

## Use this skill when

- Selecting the appropriate Spring Boot test slice (`@WebMvcTest`, `@DataJpaTest`, `@JdbcTest`, or `@SpringBootTest` + `@AutoConfigureMockMvc`).
- Writing negative REST contract assertions (`400` Bean Validation field maps, `401`/`403` auth/RBAC, `409` optimistic-lock/idempotency conflicts).
- Verifying `@ActiveProfiles("prod")` endpoint lockdowns (`/swagger-ui/**`, `/v3/api-docs/**`, `/actuator/**`, `/h2-console/**`) and HMAC-SHA256 webhook verification.
- Testing multithreaded `@Version` optimistic locking, Flyway migrations, or PostgreSQL/Redis integration parity.

## Do not use this skill when

- Managing the language-agnostic Red-Green-Refactor TDD cadence or coverage gates — pair with `tdd-workflows-tdd-cycle`.
- Writing browser-level Playwright or Cypress user-journey tests — use `e2e-testing-patterns`.
- Modifying `pom.xml` Surefire/Failsafe/JaCoCo plugin settings — use `maven-build-modernizer`.

## Instructions

### 1. Choose the Right Spring Test Slice and Isolation Model

| Goal | Annotation Stack | Isolation Rule |
|---|---|---|
| Controller JSON/validation/security | `@WebMvcTest(Ctrl.class)` | Mock services; fast HTTP slice. |
| JPA queries/indexes/constraints | `@DataJpaTest` | Embedded or Testcontainers DB. |
| Raw JDBC analytics DAO | `@JdbcTest` | Tests SQL syntax & `ResultSet` mapping. |
| Full checkout/security/Flyway flow | `@SpringBootTest` + `@AutoConfigureMockMvc` | Real filters, `@RestControllerAdvice`, and migrations. |

- Never place class-level `@Transactional` on tests that spawn `ExecutorService` worker threads or assert commit-time rollback behavior; uncommitted test transactions hide setup rows from worker threads and mask `@Version` conflicts. Clean up explicitly or use `@DirtiesContext(classMode = AFTER_CLASS)` sparingly.

### 2. REST Contract and Production Profile Lockdown Tests

1. Assert `ApiResponse` error payloads across negative paths:
   - Invalid DTOs -> `400` with field error map.
   - Missing/expired JWT -> `401`; wrong role or foreign resource -> `403`; missing entity -> `404`.
2. Use `@Nested` + `@NestedTestConfiguration(OVERRIDE)` with `@ActiveProfiles("prod")` and `@ActiveProfiles("dev")` inner classes (injecting dummy env properties via `@SpringBootTest(properties = ...)`) to verify `prod` denies Swagger, OpenAPI, H2 console, and Actuator while `dev` permits them.

### 3. HMAC Webhook and Idempotency Tests

1. Implement a deterministic test helper computing `HmacSHA256` hex signatures from the configured test webhook secret.
2. Cover four mandatory cases:
   - Valid signature -> `200` and state updated once.
   - Tampered payload or wrong secret -> `400`/`401` and state unchanged.
   - Missing or malformed signature header -> rejected cleanly.
   - Duplicate webhook event ID or `Idempotency-Key` replay -> returns original result without double-charging or double-deducting stock.

### 4. Multithreaded Optimistic Locking and DB Parity

1. Use `ExecutorService`, `CountDownLatch` (`readyLatch`, `startLatch`, `doneLatch`), and `TransactionTemplate(TransactionDefinition.PROPAGATION_REQUIRES_NEW)` against committed DB rows (e.g., `stock = 1`) so concurrent threads collide simultaneously.
2. Assert exact outcomes:
   - Winner count equals `1` and loser conflict/rejection count equals `threads - 1` (`OptimisticLockingFailureException` or `BadRequestException`).
   - Final inventory equals `0` (never negative) and loser state rolls back cleanly.
3. Validate Flyway `V1`–`Vn` scripts with `ddl-auto: validate` in `test`; when testing PostgreSQL-specific SQL or Redis behavior beyond H2 `MODE=PostgreSQL`, add `*IT.java` tests using Testcontainers bound to `maven-failsafe-plugin`.

### ShopKart Stack Conventions

- **Test Profile Config**: `backend/src/test/resources/application-test.yml` configures H2 `MODE=PostgreSQL`, Flyway `V1`–`V4`, `ddl-auto: validate`, and dummy JWT/Razorpay test secrets.
- **Reference Suites (`backend/src/test/java/com/shopkart/`)**:
  - `SecurityAndProfileComplianceTests.java`: `@Nested` `prod` vs `dev` endpoint lockdown checks.
  - `ConcurrencyAndOptimisticLockTests.java`: `CountDownLatch` + `PROPAGATION_REQUIRES_NEW` contention tests.
  - `InventoryAndCheckoutIntegrationTests.java`, `PaymentWorkflowIntegrationTests.java`, `SalesAnalyticsJdbcDaoTests.java`, and `Review2MasterValidationTests.java` (`@DirtiesContext(AFTER_CLASS)`).
- **Current CI Reality**: All 15 suites are `*Tests.java` run by Surefire; Testcontainers and `*IT.java` Failsafe execution are not yet configured in `backend/pom.xml`.

## Safety

- Never run integration tests against live production databases or real payment gateway keys; verify `payment.mock-enabled` and test secrets stay isolated to the `test` profile.
- Avoid unguarded `@DirtiesContext` on every test class so Spring context caching stays fast.

## Verification

1. Run targeted suites during iteration:

   ```bash
   cd backend && ./mvnw -B test -Dtest="ConcurrencyAndOptimisticLockTests,SecurityAndProfileComplianceTests"
   ```

2. Run the full suite and coverage report:

   ```bash
   cd backend && ./mvnw -B clean verify
   ```

   Pass criterion: exit code `0`, zero failures/errors in `backend/target/surefire-reports/`, and refreshed JaCoCo output in `backend/target/site/jacoco/index.html`.

## Related Skills

- `tdd-workflows-tdd-cycle` — Red-Green-Refactor workflow discipline and coverage targets.
- `e2e-testing-patterns` — Browser-level Playwright and Cypress end-to-end user journeys.
- `java-clean-architecture` — Designing testable `@Transactional` and DTO service boundaries.
- `java-security-auditor` — Identifying auth, BOLA, and HMAC security edge cases to test.
- `maven-build-modernizer` — Configuring Surefire, Failsafe (`*IT.java`), and JaCoCo gates in `pom.xml`.
