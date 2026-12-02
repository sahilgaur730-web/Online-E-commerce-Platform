# Contributing to ShopKart

Thank you for contributing to ShopKart! To maintain exceptional software engineering standards and zero-defect deployments, all contributors must adhere to this guide.

---

## 1. Branching Strategy & Git Flow

We follow standard **Feature Branching**:
- `main`: Production-ready, verified code. All pushes require CI build and test verification.
- `feature/<feature-name>`: New capabilities (e.g., `feature/payment-webhook-idempotency`).
- `bugfix/<issue-name>`: Defect remediations (e.g., `bugfix/concurrency-stock-deduction`).
- `chore/<task-name>`: Dependency updates, CI workflows, documentation.

---

## 2. Conventional Commits

Commit messages must follow the [Conventional Commits](https://www.conventionalcommits.org/) specification:

```text
<type>(<scope>): <short summary>

[optional body explaining WHY the change was made]

[optional footer(s)]
```

### Types:
- `feat`: A new user-facing or architectural feature.
- `fix`: A bug fix or defect remediation.
- `sec`: Security hardening, secret sanitization, or authentication fix.
- `refactor`: Code restructure that neither fixes a bug nor adds a feature.
- `test`: Adding or refactoring automated unit, integration, or security tests.
- `docs`: Documentation updates (README, ARCHITECTURE, inline Javadocs).
- `chore`: Tooling, build plugins, or CI workflows.

### Example:
```text
sec(auth): externalize jwt secret and enforce 256-bit entropy fail-fast

- Binds JwtProperties via strongly typed @ConfigurationProperties
- Rejects weak or placeholder secrets on application boot
- Prevents hardcoded secret leakage across production artifacts
```

---

## 3. Code Standards & Style Guide

- **Language Level:** Java 17 (Spring Boot 3.3.4).
- **Naming Conventions:** Standard CamelCase for Java classes, camelCase for methods/variables, UPPER_SNAKE_CASE for constants.
- **Checkstyle:** All code must conform to `checkstyle.xml`. Run `./mvnw checkstyle:check` before pushing.
- **Logging:** Use SLF4J structured logging (`log.info()`, `log.warn()`, `log.error()`). **Never** use `System.out.println` or log sensitive data (passwords, tokens, HMAC secrets, PII).
- **Layer Boundaries:** Controllers return DTOs wrapped in `ApiResponse<T>`. Never return raw `@Entity` models to HTTP clients.
- **Transactions:** Enforce explicit `@Transactional` boundaries with deterministic ordering to prevent database deadlocks.

---

## 4. Local Build & Test Verification

Before submitting a Pull Request, verify the complete build and test suite passes locally (matches `.github/workflows/ci.yml`):

```bash
# 1. Backend Verification (Enforcer, Checkstyle, unit/integration/security tests, JaCoCo coverage)
./mvnw -B clean verify
# Windows PowerShell / CMD:
# .\mvnw.cmd -B clean verify

# 2. Frontend Verification (OxLint, all .mjs test suites, Vite production build)
cd frontend
npm run lint
node --test src/test/*.mjs
npm run build
```

---

## 5. Security & Secret Protection

- **Zero Hardcoded Secrets:** Never commit `.env` files, API keys, passwords, or test sandbox secrets.
- Always reference environment variables (`${JWT_SECRET}`, `${PAYMENT_SANDBOX_SECRET}`, `${DB_PASSWORD}`) with safe placeholders in `.env.example`.
- Gate all non-production endpoints (H2 console, debug routes, mock payment bypasses) strictly behind `@Profile("dev")`.
