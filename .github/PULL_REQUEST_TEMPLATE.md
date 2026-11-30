## Description

<!-- Provide a brief explanation of what this pull request changes, why it is needed, and link any relevant issue. -->

## Changes Checklist

- [ ] **Zero Hardcoded Secrets**: All keys, passwords, and tokens reference external environment variables.
- [ ] **Layered DTO Boundaries**: API endpoints strictly accept and return typed DTOs (no raw JPA `@Entity` leakages).
- [ ] **Transactions & Concurrency**: Explicit `@Transactional` boundaries with deterministic ASC ordering and `@Version` optimistic locking.
- [ ] **Flyway Database Migrations**: Relational schema updates accompanied by versioned, reproducible migration scripts (`V1`–`V4`).
- [ ] **Centralized Exception Handling**: Standard RFC-7807 compliant error payloads with zero stack trace leakage.
- [ ] **Responsive & Accessible UI**: Responsive CSS tokens without horizontal scroll overflows; WCAG AA contrast compliance (>= 4.5:1).
- [ ] **Security & RBAC Enforcement**: Role-based access control tested across BUYER, SELLER, and ADMIN roles; dev endpoints gated by profile.

## Verification & Testing

<!-- Detail the steps you took to verify your changes locally. Include commands and test suite summaries. -->

- [ ] `./mvnw clean verify` (Backend compilation, Checkstyle, Unit, Integration, and JaCoCo coverage passed)
- [ ] `npm run lint` (Frontend oxlint: 0 warnings, 0 errors)
- [ ] `node --test src/test/*.mjs` (Frontend Challenger & Remediation test suites passed)

## Screenshots or Logs (if applicable)

<!-- Add before/after screenshots or terminal execution snippets. -->
