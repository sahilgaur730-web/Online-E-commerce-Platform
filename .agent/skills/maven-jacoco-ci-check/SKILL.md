---
name: maven-jacoco-ci-check
description: >-
  Run ShopKart backend Maven tests and JaCoCo coverage report generation from backend/
  (mvn test jacoco:report or ./mvnw -B clean verify), confirm backend/target/site/jacoco/index.html
  exists and is freshly timestamped, and verify GitHub Actions CI (.github/workflows/ci.yml) status
  for the latest commit SHA. Use when validating backend tests, coverage, or CI pass status.
---

# Maven, JaCoCo & CI Status Check

Verify backend compilation, Checkstyle, JUnit 5 tests, fresh JaCoCo coverage output under `backend/target/site/jacoco/index.html`, and GitHub Actions CI status for the active commit SHA.

## When to Use

- Confirming backend tests and JaCoCo coverage reports are green and freshly generated before a release, PR, or viva.
- Diagnosing Surefire/Failsafe test failures, Checkstyle violations (`backend/checkstyle.xml`), or JaCoCo report errors.
- Checking `.github/workflows/ci.yml` status after pushing to GitHub.

## Workflow Steps

1. **Record the target commit SHA and timestamp baseline:**
   ```bash
   git rev-parse HEAD
   ```
   Note the current wall-clock time before running Maven so report freshness can be verified objectively.
2. **Run Maven tests and JaCoCo report from `backend/`:**
   - Fast test + JaCoCo cycle (runs `enforcer`, `checkstyle`, `prepare-agent`, Surefire tests, and `jacoco:report` per `backend/pom.xml`):
     ```powershell
     Push-Location backend
     mvn test jacoco:report
     Pop-Location
     ```
     *(Bash/POSIX alternative: `cd backend && mvn test jacoco:report && cd ..`)*
   - Or full CI-equivalent lifecycle (adds `clean`, packaging, `maven-failsafe-plugin` `integration-test`/`verify` phases, and phase-bound `jacoco:report`):
     ```powershell
     .\mvnw.cmd -B clean verify
     ```
     *(Linux/macOS: `./mvnw -B clean verify`)*
3. **Verify report existence and fresh timestamp (from repository root):**
   Confirm `backend/target/site/jacoco/index.html` exists and its `LastWriteTime` is newer than the test run start time:
   ```powershell
   Get-Item backend/target/site/jacoco/index.html | Select-Object FullName, LastWriteTime, Length
   ```
4. **Check GitHub Actions CI run status (`.github/workflows/ci.yml`):**
   - Check if `gh` CLI is installed and authenticated (`gh auth status`).
   - If authenticated, query recent runs for `ci.yml` and match `headSha` against `git rev-parse HEAD`:
     ```bash
     gh run list --workflow=ci.yml --limit 5 --json databaseId,headSha,status,conclusion,createdAt,url
     ```
   - If `gh` is missing or unauthenticated, report that explicitly and provide the exact `git rev-parse HEAD` SHA so the user can check the GitHub Actions UI.

## Guardrails

- **Surface failures clearly:** Report exact failing test class/method names (from Surefire output or `backend/target/surefire-reports/`), Checkstyle violations, or JaCoCo plugin errors before continuing.
- **Never skip quality gates** (`-DskipTests`, `-Dmaven.test.skip=true`, or `-Dcheckstyle.skip=true`).
- **Never mark CI as passing** unless an actual `.github/workflows/ci.yml` run matching the latest `git rev-parse HEAD` SHA has `conclusion == "success"`.

## Expected Output

- Maven execution result (`Tests run`, `Failures`, `Errors`, `Skipped`) and any failure diagnostics.
- Verified file path and `LastWriteTime` of `backend/target/site/jacoco/index.html`.
- GitHub Actions CI run status matched to `git rev-parse HEAD` (or an explicit `UNVERIFIED` note if `gh` CLI is not installed/authenticated or the commit has not been pushed).
