---
name: backward-safe-schema-migrator
description: >-
  Safely extend ShopKart's Spring Boot Address schema, Flyway migrations, DTOs, service, and
  controller (backend/src/main/java/com/shopkart/entity/Address.java, AddressDto.java,
  AddressService.java, AddressController.java, V5__*.sql) to persist nullable latitude, longitude,
  landmark, and defaulted addressType ("HOME"). Run mvn test jacoco:report to verify tests and
  coverage. Use when modifying backend address fields, migrations, or validation.
---

# Backward-Safe Schema Migrator

Extend ShopKart's Spring Boot 3.3 / JPA / Flyway Address stack (`Address.java`, `AddressDto.java`, `AddressService.java`, `AddressController.java`) to persist map coordinates (`latitude`, `longitude`) and address metadata without breaking existing database rows, `ddl-auto: validate`, or existing JUnit 5 suites.

## When to Use

- Adding `latitude`, `longitude`, `landmark`, or `addressType` persistence/validation to `backend/src/main/java/com/shopkart/entity/Address.java` and `AddressDto.java`.
- Writing a Flyway migration (`backend/src/main/resources/db/migration/V5__*.sql`) compatible with both H2 (`MODE=PostgreSQL`) and PostgreSQL 16.
- Updating `AddressService.java` mapping/defaults, `OrderService.java` snapshot formatting (if needed), and running `mvn test jacoco:report` / `.\mvnw.cmd -B clean verify`.

## Workflow Steps

1. **Author backward-safe Flyway migration (`V5__add_address_geo_columns.sql`):**
   - Inspect existing migrations `backend/src/main/resources/db/migration/V1__init_schema.sql` through `V4__constraints_indexes_and_sku.sql`.
   - Note that `application-dev.yml`, `application-prod.yml`, and `application-test.yml` all enforce `spring.jpa.hibernate.ddl-auto: validate` with Flyway enabled. Any new JPA column **must** exist in Flyway.
   - Create `backend/src/main/resources/db/migration/V5__add_address_geo_columns.sql` using nullable columns compatible with both H2 PostgreSQL mode and PostgreSQL 16:
     ```sql
     ALTER TABLE addresses ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
     ALTER TABLE addresses ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
     ```
   - Backfill/ensure `address_type` remains safe for existing rows (note `V1__init_schema.sql` defines `address_type VARCHAR(50) NOT NULL`).

2. **Extend `Address.java` and `AddressDto.java` safely:**
   - In `backend/src/main/java/com/shopkart/entity/Address.java`:
     - Add nullable `private Double latitude;` and `private Double longitude;` with getters/setters (`@Column` nullable by default).
     - Keep `private String landmark;` nullable and `private String addressType = "HOME";`.
   - In `backend/src/main/java/com/shopkart/dto/AddressDto.java`:
     - Add `private Double latitude;` and `private Double longitude;` with optional range validation (`@DecimalMin("-90.0") @DecimalMax("90.0")` for `latitude`, `@DecimalMin("-180.0") @DecimalMax("180.0")` for `longitude`).
     - **Critical contract check:** preserve exact `@NotBlank` messages (`"Full name is required"`, `"Phone is required"`, `"Pincode is required"`, `"Street address is required"`, `"City is required"`, `"State is required"`) asserted by `InventoryAndCheckoutIntegrationTests.java` (lines 383–385) and `ControllerContractAndRbacTests.java`.
     - If adding `@Pattern` for Indian `pincode` (`^[1-9]\d{5}$`) and `phone` (`^[6-9]\d{9}$`), use `^$|^[1-9]\d{5}$` and `^$|^[6-9]\d{9}$` so empty string `""` (sent by `ControllerContractAndRbacTests.java` line 177) never causes `@Pattern` to overwrite `@NotBlank` in `GlobalExceptionHandler.java`'s `Map<String, String>` field errors (existing tests use valid Indian formats like `9876543210` and `560001`/`560103`), and restrict/normalize `addressType` cleanly (`HOME`, `WORK`, `OTHER`, defaulting blank/null to `"HOME"`).

3. **Harden `AddressService.java` mapping and defaults:**
   - In `backend/src/main/java/com/shopkart/service/AddressService.java`:
     - Normalize `addressType` in **both** `addAddress()` and `updateAddress()` (note `updateAddress` line 85 previously called `address.setAddressType(dto.getAddressType())` without null/blank fallback, which could fail `NOT NULL` constraint if omitted on `PUT`!):
       ```java
       String resolvedType = (dto.getAddressType() != null && !dto.getAddressType().isBlank())
               ? dto.getAddressType().trim().toUpperCase()
               : "HOME";
       ```
     - Map `latitude` and `longitude` (and `landmark`) in `addAddress`, `updateAddress`, and `toDto(Address a)`.
     - Preserve per-user ownership checks (`AccessDeniedException` -> `403 Forbidden`) and default-address switching (`isDefault`).
   - Verify `DataInitializer.java` (`backend/src/main/java/com/shopkart/init/DataInitializer.java`) and `OrderService.java` (`buildAndSaveOrder` `shippingAddressSnapshot`) continue working unchanged or optionally include landmark when present.

4. **Add JUnit 5 & MockMvc tests:**
   - Add tests (in `ControllerContractAndRbacTests.java` or a new `AddressGeoPersistenceTests.java`) verifying:
     - Creating an address **without** `latitude`, `longitude`, `landmark`, or `addressType` succeeds (`200 OK`) and defaults `addressType` to `"HOME"`.
     - Creating and updating an address **with** `latitude`, `longitude`, `landmark`, and `addressType = "WORK"` or `"OTHER"` persists and returns exact coordinates via `GET /api/addresses`.
     - Updating an address with omitted `addressType` falls back to `"HOME"` rather than `500`/DB constraint error.
     - Invalid PIN/mobile or out-of-range coordinates (`latitude = 120.0`) return `400 Bad Request` with `ApiResponse` field errors.
   - Ensure compliance with `backend/checkstyle.xml` (no star imports, no tab characters, proper braces/modifiers — Checkstyle runs on test sources too!).

5. **Run full Maven tests, Checkstyle, and JaCoCo report:**
   ```powershell
   Push-Location backend
   mvn test jacoco:report
   Pop-Location
   ```
   Or full CI-parity verify:
   ```powershell
   .\mvnw.cmd -f backend/pom.xml -B clean verify
   ```
   Confirm `backend/target/site/jacoco/index.html` is freshly generated and all suites pass.

## Guardrails

- **Never add `NOT NULL` columns without a safe default** in Flyway or JPA entities, or break existing rows seeded by `DataInitializer.java` / tests.
- **Never skip or disable tests or Checkstyle** (`-DskipTests`, `-Dmaven.test.skip=true`, `-Dcheckstyle.skip=true`) or weaken assertions in `ControllerContractAndRbacTests.java`, `InventoryAndCheckoutIntegrationTests.java`, or `M1SecurityHardeningTests.java`.
- **Never reduce JaCoCo coverage thresholds** or omit Checkstyle verification (`includeTestSourceDirectory=true` in `backend/pom.xml`).

## Expected Output

- Flyway migration `backend/src/main/resources/db/migration/V5__add_address_geo_columns.sql`.
- Backward-compatible updates to `Address.java`, `AddressDto.java`, `AddressService.java`, and JUnit 5 tests.
- Green `mvn test jacoco:report` (and `.\mvnw.cmd -f backend/pom.xml -B clean verify`) output with refreshed `backend/target/site/jacoco/index.html`.
