---
name: java-clean-architecture
description: >-
  Design and refactor Java and Spring Boot applications for clean layered boundaries, DTO isolation, JPA entity normalization, transactional atomicity, optimistic concurrency control, and idempotency. Use when restructuring Spring Boot packages, decomposing bloated services, tuning JPA fetch/indexes, or enforcing architectural and caching invariants.
---

# Java Clean Architecture

Enforce clean modular-monolith boundaries, JPA data integrity, transactional atomicity, concurrency safety, and resilient caching in Java and Spring Boot applications.

## Use this skill when

- Auditing or enforcing Spring Boot package boundaries (`controller` -> `service` -> `repository` -> `entity`/`dto`).
- Decomposing oversized `@Service` classes or >40-line orchestration methods (e.g., multi-step checkout) without altering behavior.
- Designing or auditing JPA entities (`@Table(indexes=...)`, `@Version` optimistic locking, Bean Validation, fetch strategies).
- Hardening `@Transactional` boundaries (`rollbackFor`, `Propagation.MANDATORY`), idempotency keys, `@RestControllerAdvice` error contracts, or Redis caching.

## Do not use this skill when

- Applying small language-agnostic code cleanups (renaming, local variable extraction) across non-Java files — use `code-refactoring-refactor-clean`.
- Setting up automated AI PR-commenting workflows — use `code-review-ai-ai-review`.
- Auditing Spring Security filter chains, JWT crypto, or secret bindings — use `java-security-auditor`.
- Writing concurrency or MockMvc integration tests — pair with `java-integration-tester`.

## Instructions

### 1. Layered Boundaries and DTO Contracts

1. Enforce strict dependency direction across packages:
   - `controller`: HTTP binding (`@Valid`), `@AuthenticationPrincipal`, status codes, and DTO responses only; never inject `Repository` beans directly.
   - `service`: business rules, transaction orchestration, and DTO mapping; never import `jakarta.servlet.*`.
   - `repository` / `entity`: persistence abstractions only; never expose JPA entities directly in REST responses.
2. Wrap REST payloads in a uniform response envelope (e.g., `ApiResponse<T>`) and centralize exception-to-HTTP-status mapping inside `@RestControllerAdvice`.
3. Isolate heavy analytical aggregations into dedicated read DAOs (e.g., parameterized `java.sql.PreparedStatement` DAOs) instead of loading wide ORM object graphs.

### 2. Service Decomposition and Transactional Atomicity

1. Split >40-line service orchestrators into cohesive private or domain helper methods/services (validation, pricing/tax, stock deduction, order persistence, post-commit async events).
2. Enforce `@Transactional(rollbackFor = Exception.class)` on multi-step orchestrators or explicit `TransactionTemplate` scopes when combining pessimistic locks and idempotency checks.
3. Require `Propagation.MANDATORY` on low-level inventory/ledger mutators so they fail fast outside an active transaction, and offload non-critical work (emails, invoice generation) to `@Async` executors after commit.

### 3. JPA Normalization, Indexes, and Fetch Discipline

1. Disable Open Session in View (`spring.jpa.open-in-view: false`) so lazy-loading mistakes fail in tests instead of holding DB connections open during JSON serialization.
2. Default `@ManyToOne` and `@OneToMany` relations to `FetchType.LAZY` and load needed graphs per query via `@EntityGraph` or `JOIN FETCH`; eliminate unnecessary `FetchType.EAGER` annotations that cause N+1 queries.
3. Declare `@Table(indexes = ...)` on foreign keys and lookup columns (`sku`, `orderId`, `userId`, `idempotencyKey`), and pair every schema change with a versioned Flyway migration verified by `hibernate.ddl-auto: validate`.

### 4. Concurrency, Idempotency, and Cache Hygiene

1. Protect contended stock/deal rows with `@Version` optimistic locking (mapping `ObjectOptimisticLockingFailureException` to HTTP `409 Conflict`), and lock multi-item updates in deterministic primary-key ASC order when using `PESSIMISTIC_WRITE` locks to avoid deadlocks.
2. Enforce `Idempotency-Key` deduplication backed by unique DB constraints on state-mutating `POST` checkout/payment endpoints.
3. Guard `@Cacheable` with `unless = "#result == null || #result.isEmpty()"` so cold-start seeding never caches empty lists, configure `disableCachingNullValues()`, and register a `CacheErrorHandler` that logs warnings and falls back to DB when Redis is unavailable.

### ShopKart Stack Conventions

- **Package Layout (`backend/src/main/java/com/shopkart/`)**:
  - `controller/` (15), `service/` (19), `repository/` (18 + `repository/jdbc/SalesAnalyticsJdbcDao.java`), `entity/` (18), `model/` (3 enums), `dto/` (34).
  - `exception/GlobalExceptionHandler.java`, `common/ApiResponse.java`, `config/CacheConfig.java` (`RedisCacheManager`, 10m TTL, DB fallback).
- **Verified Concurrency & Schema Patterns**:
  - `OrderService.java`: `TransactionTemplate`, `userRepository.findByIdForUpdate`, deterministic `productId` ASC sort, `IdempotencyService`.
  - `InventoryService.java`: `Propagation.MANDATORY`, `@CacheEvict`; `Product` & `FlashDeal`: `@Version`; Flyway `V1`–`V4` + `ddl-auto: validate` + HikariCP (`max=20`, `minIdle=10` in `prod`).
- **Known ShopKart Architectural Debt**:
  - `CategoryService` returns raw `Category` entities to `CategoryController` (which maps via `CategoryDto::fromEntity`) instead of mapping inside the service layer.
  - `Product` (`category`, `seller`, `images`) and `Order` (`buyer`, `items`) still declare `FetchType.EAGER`.
  - `OrderService.java` (1122 lines) should be kept modularized into focused helper components/methods.

## Safety

- Preserve external REST/DTO contracts when decomposing services or changing fetch strategies; run integration tests after changing `@Transactional` propagation or `FetchType`.
- Never edit already-applied Flyway `V1`–`V4` files; always add a new `V<n>__*.sql` migration.

## Verification

1. Confirm controllers do not import `com.shopkart.repository.*` and services do not import `jakarta.servlet.*`.
2. Run style, compilation, and integration verification:

   ```bash
   cd backend && ./mvnw -B checkstyle:check clean verify
   ```

   Pass criterion: exit code `0`, `ddl-auto: validate` passes against Flyway migrations, and concurrency/checkout tests pass.

## Related Skills

- `code-refactoring-refactor-clean` — Language-agnostic micro-refactoring and SOLID smell cleanup.
- `code-review-ai-ai-review` — Automated PR review and complexity triage workflows.
- `java-security-auditor` — Enforcing controller/filter auth and secret boundaries.
- `java-integration-tester` — Writing multithreaded `@Version`, Flyway parity, and MockMvc tests.
