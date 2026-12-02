---
name: repo-docs-ci-packager
description: >-
  Create and audit repository documentation, Mermaid architecture and ER diagrams, environment templates, gitignore hygiene, GitHub Actions CI workflows, Docker Compose stacks, and Vercel deployment configs. Use when updating README documentation, aligning CI pipelines, or packaging full-stack Java and React repositories for production.
---

# Repo Docs & CI Packager

Keep repository documentation, environment templates, `.gitignore` rules, CI/CD pipelines, Docker/Compose stacks, and edge deployment manifests accurate, synchronized, and production-ready.

## Use this skill when

- Writing or updating root `README.md`, `docs/ARCHITECTURE.md`, or `CONTRIBUTING.md` (tech matrices, module trees, Mermaid ER/sequence diagrams, and exact run/test commands).
- Auditing `.env.example` vs `application*.yml` / `docker-compose.yml` for variable parity and `.gitignore` for secret/build-artifact exclusions.
- Building or fixing `.github/workflows/*.yml` for split Java/Maven backend and Node/Vite frontend CI jobs.
- Packaging multi-stage `Dockerfile`s, `docker-compose.yml`, `nginx.conf`, or `vercel.json` / `.vercelignore` in dual-root repositories.

## Do not use this skill when

- Changing Maven plugin versions, BOMs, or Checkstyle/JaCoCo rules inside `pom.xml` — use `maven-build-modernizer`.
- Configuring AI PR-review bots (CodeQL, Semgrep, LLM commenters) — use `code-review-ai-ai-review`.
- Auditing Java/Spring Security code or cryptographic logic — use `java-security-auditor`.
- Auditing React CSS/UI responsiveness — use `responsive-ui-auditor`.

## Instructions

### 1. Environment Variable and Git Hygiene Audit

1. Diff every `${VAR}` placeholder in `application*.yml`, `docker-compose.yml`, and frontend `VITE_*` usage against `.env.example` (and module `.env.example` templates); ensure every variable uses safe dummy placeholders—never real secrets.
2. Confirm `.gitignore` excludes `.env`, `.env.*` (with `!.env.example`), `target/`, `dist/`, `node_modules/`, `.next/`, IDE metadata, and log/upload artifacts while keeping `mvnw`, `mvnw.cmd`, and `.mvn/wrapper/` tracked.

### 2. Root Documentation and Mermaid Parity

1. Cross-check every technology version (Java, Spring Boot, PostgreSQL, Redis, Node, React, Vite, Tailwind), file path, and CLI command in `README.md` and `docs/ARCHITECTURE.md` against actual manifests (`pom.xml`, `package.json`, `docker-compose.yml`, `.github/workflows/*.yml`).
2. Keep Mermaid `erDiagram` and `sequenceDiagram`/`flowchart` blocks syntactically valid and synchronized with Flyway/entity schemas and API flows.

### 3. GitHub Actions CI Pipeline Alignment

1. Split backend and frontend jobs on `push`/`pull_request` to `main`:
   - **Backend job**: `actions/setup-java@v4` (Temurin `17`), `actions/cache@v4` on `~/.m2/repository` keyed by `hashFiles('**/pom.xml')`, `chmod +x` on Maven wrapper scripts, and `./mvnw -B clean verify`.
   - **Frontend job**: `actions/setup-node@v4` (Node `20+` matching `engines.node`), npm cache on `frontend/package-lock.json`, `npm ci`, `npm run lint`, **all** frontend test scripts (glob or complete list), and `npm run build`.

### 4. Container and Dual-Root Edge Packaging

1. **Dockerfiles**:
   - Use multi-stage builds (`eclipse-temurin:17-jdk-alpine` -> `17-jre-alpine`; `node:20-alpine` -> `nginx:alpine`) and run backend containers as a non-root user.
   - Configure Nginx SPA fallback (`try_files $uri $uri/ /index.html`) plus `/api/` and `/uploads/` proxy rules to `backend:8080`.
2. **Docker Compose**:
   - Enforce service healthchecks (`pg_isready`, `redis-cli ping`) and `depends_on: condition: service_healthy`.
   - Set `SPRING_PROFILES_ACTIVE=prod`, `SPRING_JPA_HIBERNATE_DDL_AUTO=validate`, `SPRING_FLYWAY_ENABLED=true`, and `SPRING_CACHE_TYPE=redis`.
3. **Dual-root PaaS isolation**:
   - In repositories hosting both `backend/`+`frontend/` and root Next.js/Prisma files, keep `.vercelignore`, `vercel.json` (`outputDirectory: frontend/dist`, SPA rewrite excluding `/api/`), and `frontend/vercel.json` aligned so root configs never leak into Vite builds.

### ShopKart Stack Conventions

- **Canonical Files**:
  - `README.md`, `docs/ARCHITECTURE.md`, `CONTRIBUTING.md`, `.github/PULL_REQUEST_TEMPLATE.md`, `.env.example`, `backend/.env.example`, `.github/workflows/maven-ci.yml`.
  - `docker-compose.yml` (`postgres:16-alpine`, `redis:7-alpine`), `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `vercel.json`, `frontend/vercel.json`, `.vercelignore`, root `mvnw` (`-f backend/pom.xml`).
- **Verified ShopKart Doc/CI Drift to Guard Against**:
  1. `README.md:40,91` still states `PostgreSQL 15+` whereas `docker-compose.yml:6` and `docs/ARCHITECTURE.md:5` run `PostgreSQL 16`.
  2. `README.md:105` says CI runs `./mvnw clean test`, whereas `.github/workflows/maven-ci.yml:39` runs `cd backend && ./mvnw -B clean verify`.
  3. `.github/workflows/maven-ci.yml:67-69` executes only 3 of the 5 `frontend/src/test/*.mjs` files (omitting `HeroCarouselImages.test.mjs` and `StoryHighlightsDirectNav.test.mjs`), unlike `CONTRIBUTING.md:72`'s `node --test src/test/*.mjs`.

## Safety

- Never commit real API keys, DB passwords, or JWT secrets into `.env.example`, `docker-compose.yml`, or workflow files.
- Never remove `.vercelignore` exclusions for root `src/`, `prisma/`, `postcss.config.mjs`, or `backend/` without testing Vite/Vercel packaging.

## Verification

1. Validate JSON/Compose manifests:

   ```bash
   node -e "for (const f of ['vercel.json','frontend/vercel.json','frontend/package.json']) JSON.parse(require('fs').readFileSync(f,'utf8'))"
   docker compose config --quiet
   ```

2. Cross-check all documented commands in `README.md` and `CONTRIBUTING.md` against `.github/workflows/maven-ci.yml`, `backend/pom.xml`, and `frontend/package.json`. Pass criterion: zero syntax errors, zero undocumented `${VAR}` env bindings, and zero doc-to-CI drift.

## Related Skills

- `security-auditor` — Secrets hygiene and compliance documentation review.
- `code-review-ai-ai-review` — AI-assisted PR review workflow integration.
- `maven-build-modernizer` — Maintaining the Maven build commands and Docker `.m2` caching layers.
- `responsive-ui-auditor` — Maintaining frontend lint/test scripts and `vercel.json` deployment targets.
- `java-security-auditor` — Defining required `prod` environment variables and secret constraints.
