---
name: maven-vite-build-debugger
description: >-
  Diagnose and fix build, Checkstyle, JUnit/Spring test, JaCoCo, oxlint, Node test, and Vite
  bundling failures across ShopKart's Maven backend (backend/pom.xml, backend/checkstyle.xml) and
  Vite/React frontend (frontend/package.json, frontend/vite.config.js, frontend/src/api/client.js).
  Invoke when local CI reproduction or GitHub Actions logs show compilation, lint, test, or bundle errors.
---

# Maven & Vite Build Debugger

Apply minimal, root-cause fixes to real backend (Maven/Spring Boot/JaCoCo) and frontend (Vite/React/`oxlint`) build and test failures without weakening quality gates.

## When to Use

- `backend-verify` fails on `maven-enforcer-plugin`, `maven-checkstyle-plugin` (`backend/checkstyle.xml`), `maven-compiler-plugin`, Surefire (`mvn test`), Failsafe (`clean verify`), or `jacoco:report`.
- `frontend-build` fails on `npm run lint` (`oxlint` / `frontend/.oxlintrc.json`), `node --test src/test/*.mjs`, or `npm run build` (`vite build` / `frontend/vite.config.js`).

## Workflow Steps

1. **Diagnose and fix Backend (`backend/`) failures:**
   - **Enforcer & Checkstyle (`validate` phase):**
     - Check `backend/pom.xml` rules (`Java [17,)`, `Maven [3.9.0,)`, `<dependencyConvergence/>`) and `backend/checkstyle.xml` (`FileTabCharacter`, `AvoidStarImport`, `UnusedImports`, `RedundantImport`, naming, braces, `includeTestSourceDirectory=true`). Fix the offending dependency conflict or Java/test source style directly.
   - **Compilation (`<release>17</release>`):**
     - Fix Java 17 API compatibility, missing imports, or mismatched DTO/service signatures.
   - **JUnit 5 / Spring / DB Tests:**
     - Inspect failing classes/methods in `backend/target/surefire-reports/*.txt` and `backend/target/failsafe-reports/*.txt`.
     - Check `backend/src/test/resources/application.yml` and `application-test.yml` for H2, Flyway, Redis, or JWT test configuration issues.
   - **JaCoCo (`jacoco-maven-plugin:0.8.16`):**
     - Run from `backend/`:
       ```powershell
       Push-Location backend
       try {
         mvn test jacoco:report
       } finally {
         Pop-Location
       }
       ```
       Verify `backend/target/site/jacoco/index.html` regenerates cleanly, then run full `.\mvnw.cmd -B clean verify`.

2. **Diagnose and fix Frontend (`frontend/`) failures:**
   - **Lint (`npm run lint` -> `oxlint`):**
     - Check `frontend/.oxlintrc.json` (`plugins: ["react", "oxc"]`, `react/rules-of-hooks: "error"`; ESLint is not used in this repo). Fix actual hook placement, dead/invalid syntax, or lint violations in `frontend/src/`.
   - **Automated `.mjs` Tests (`node --test src/test/*.mjs`):**
     - Run the failing test file directly (e.g., `node --test src/test/LoginModalVerification.test.mjs`) to isolate assertion or module errors and fix the root cause in source or test setup.
   - **Vite Build (`npm run build` -> `vite build`):**
     - Inspect `frontend/vite.config.js` (`@vitejs/plugin-react`, `@tailwindcss/vite`, `manualChunks` for `vendor` and `icons`, `/api` and `/uploads` proxy), `frontend/src/api/client.js` (`BASE_URL`, `API_ORIGIN`, `resolveAssetUrl`, exported `api` methods), JSX syntax errors, missing exports, and **case-sensitive import paths** (which pass on Windows but fail on `ubuntu-latest`).

3. **Verify the fix end-to-end:**
   - Re-run the exact failing command first, then run the full job commands (`.\mvnw.cmd -B clean verify` in `backend/`, or `npm run lint`, `node --test src/test/*.mjs`, and `npm run build` in `frontend/`) to confirm exit code `0`.

## Guardrails

- **Strictly forbid bypassing quality gates:**
  - **Never** add `-DskipTests`, `-Dmaven.test.skip=true`, `-Dcheckstyle.skip=true`, or `-Denforcer.skip=true`.
  - **Never** delete, comment out, or `@Disabled` / `.skip()` failing tests to turn CI green.
  - **Never** lower JaCoCo coverage thresholds or disable `oxlint` / Vite build checks to hide failures.
- **Minimal root-cause diffs:** Fix only what is broken; avoid unrelated refactors.

## Expected Output

- Exact failing command, file/line, and root cause diagnosed.
- Minimal list of modified files and summary of each fix.
- Re-run output confirming exit code `0` for both the targeted check and its full CI job (`.\mvnw.cmd -B clean verify` and/or `npm run lint && node --test src/test/*.mjs && npm run build`).
