---
name: maven-build-modernizer
description: >-
  Inspect, standardize, and modernize Apache Maven builds, covering pom.xml parent BOM alignment, Java toolchain enforcement, Surefire/Failsafe test separation, Checkstyle/JaCoCo quality gates, Maven Wrapper consistency, and dependency hygiene. Use when upgrading dependencies, fixing Maven build or plugin issues, or optimizing CI and Docker Maven builds.
---

# Maven Build Modernizer

Standardize Apache Maven `pom.xml` configurations, dependency BOMs, compiler/enforcer toolchains, quality-gate plugins, and reproducible CI/Docker build pipelines across Java and Spring Boot projects.

## Use this skill when

- Auditing or upgrading `pom.xml` parent versions, Spring Boot BOM alignment, or Java toolchain properties (`<java.version>`).
- Configuring `maven-enforcer-plugin`, `maven-compiler-plugin`, `maven-surefire-plugin`, `maven-failsafe-plugin`, `maven-checkstyle-plugin`, Spotless, or `jacoco-maven-plugin`.
- Resolving dependency version conflicts, duplicate transitive dependencies, scope mismatches (`runtime`/`test`), or dependency CVEs.
- Standardizing Maven Wrapper (`mvnw`, `mvnw.cmd`, `.mvn/wrapper/maven-wrapper.properties`) and multi-stage Dockerfile Maven caching.

## Do not use this skill when

- Refactoring Java application classes, packages, or JPA entities — use `java-clean-architecture` or `code-refactoring-refactor-clean`.
- Writing JUnit 5, MockMvc, or Testcontainers test code — use `java-integration-tester`.
- Authoring full GitHub Actions workflows, `docker-compose.yml`, or `README.md` — pair with `repo-docs-ci-packager`.
- Auditing Spring Security filters or application secrets — use `java-security-auditor`.

## Instructions

### 1. Wrapper and Java Toolchain Baseline

1. Verify Maven Wrapper artifacts (`mvnw`, `mvnw.cmd`, `.mvn/wrapper/maven-wrapper.properties`) stay aligned across root and subproject folders, and preserve executable permissions (`chmod +x`) for Linux CI runners.
2. Align `<java.version>` with `maven-compiler-plugin` (`<release>` or `<source>`/`<target>`) and `maven-enforcer-plugin` `requireJavaVersion` (e.g., `[17,)`).
3. Inspect the resolved build model before editing plugins or versions:

   ```bash
   ./mvnw -B help:effective-pom
   ```

### 2. Dependency and BOM Modernization

1. Inherit versions from `spring-boot-starter-parent` (or `<dependencyManagement>` BOMs) instead of manually overriding starter versions; centralize unmanaged library versions in `<properties>` (e.g., `jjwt.version`).
2. Audit `<scope>` declarations:
   - Keep JDBC drivers (`h2`, `postgresql`) and JWT runtime codecs (`jjwt-impl`, `jjwt-jackson`) in `runtime`.
   - Keep test starters and security test utilities strictly in `test`.
3. Inspect transitive conflicts and unused dependencies:

   ```bash
   ./mvnw -B dependency:tree -Dverbose
   ./mvnw -B dependency:analyze
   ```

4. Add `versions-maven-plugin` or OWASP `dependency-check-maven` inside an opt-in audit profile when checking CVEs or upgrades so offline local builds stay fast.

### 3. Plugin Lifecycle and Quality Gate Alignment

| Plugin | Lifecycle Phase | Production Gate Best Practice |
|---|---|---|
| `maven-enforcer-plugin` | `validate` | Enforce Java version (`[17,)`), Maven version, and `dependencyConvergence`. |
| `maven-checkstyle-plugin` | `validate` | Enforce `checkstyle.xml` with `failsOnError=true` once baseline passes. |
| `maven-surefire-plugin` | `test` | Run fast `*Test.java` / `*Tests.java` unit & slice suites. |
| `maven-failsafe-plugin` | `integration-test` + `verify` | Bind `integration-test` & `verify` goals for `*IT.java` / Testcontainers suites. |
| `jacoco-maven-plugin` | `initialize` + `verify` | Run `prepare-agent`, `report`, and optional `check` coverage floors. |

- Pin explicit versions for every plugin in `<build><plugins>` or `<pluginManagement>` so builds remain deterministic across developer machines and CI runners.

### 4. CI and Docker Build Optimization

1. Always pass batch mode (`-B`) in CI pipelines and container builds.
2. In multi-stage `Dockerfile`s, copy wrapper + `pom.xml` and run `./mvnw -B dependency:go-offline` before copying `src/` so source edits reuse cached `.m2` layers.

### ShopKart Stack Conventions

- **Locations & Wrapper**:
  - Root `./mvnw` (`mvnw:4-11`) injects `MAVEN_ARGS="-f backend/pom.xml"` and delegates to `backend/mvnw`.
  - `backend/.mvn/wrapper/maven-wrapper.properties` pins Apache Maven `3.9.16` (`wrapperVersion=3.3.4`).
- **Verified `backend/pom.xml` Versions & Scoping**:
  - `spring-boot-starter-parent:3.3.4`, `java.version=17`, `jjwt.version=0.12.6`, `com.razorpay:razorpay-java:1.4.3`.
  - `maven-compiler-plugin:3.13.0`, `maven-surefire-plugin:3.2.5`, `maven-failsafe-plugin:3.2.5`, `maven-enforcer-plugin:3.4.1`, `maven-checkstyle-plugin:3.3.1` (`backend/checkstyle.xml`), `jacoco-maven-plugin:0.8.16`.
  - `maven-enforcer-plugin` scopes `<rules>` inside `<execution><id>enforce-versions</id>` (`backend/pom.xml:157-171`), so run `validate` (which also triggers `validate-style`) or `enforcer:enforce@enforce-versions` rather than bare `enforcer:enforce`.
- **Known ShopKart Modernization Gaps**:
  - `maven-checkstyle-plugin` sets `<failsOnError>false</failsOnError>` (`backend/pom.xml:180`), so style violations warn without failing builds.
  - `maven-failsafe-plugin` declares no `<executions>` block and no `*IT.java` tests exist yet.
  - `jacoco-maven-plugin` has no `check` coverage floor; no `versions-maven-plugin` or OWASP dependency-check configured.

## Safety

- Inspect `help:effective-pom` before upgrading Spring Boot parent minor/major versions.
- Never pass `-DskipTests` or silence `enforcer`/`checkstyle` errors as a workaround for broken builds.

## Verification

1. Validate enforcer rules, style checks, and dependency graph from `backend/`:

   ```bash
   cd backend && ./mvnw -B validate dependency:tree
   ```

2. Run full build and test lifecycle:

   ```bash
   cd backend && ./mvnw -B clean verify
   ```

   Pass criterion: exit code `0`, zero enforcer/convergence errors, and generated reports under `backend/target/surefire-reports/` and `backend/target/site/jacoco/`.

## Related Skills

- `code-review-ai-ai-review` — CI static analysis gates and PR review automation.
- `security-scanning-security-hardening` — SBOM and software supply-chain security policy.
- `java-security-auditor` — Remediating flagged CVEs in Spring Security/JWT/gateway dependencies.
- `java-integration-tester` — Authoring `*Tests.java` and `*IT.java` suites executed by Surefire/Failsafe.
- `repo-docs-ci-packager` — Wiring `./mvnw -B clean verify` into GitHub Actions and `Dockerfile`s.
