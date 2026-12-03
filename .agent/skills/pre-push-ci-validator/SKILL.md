---
name: pre-push-ci-validator
description: >-
  Validate ShopKart frontend (frontend/) and backend (backend/) changes locally against the
  exact commands in .github/workflows/ci.yml before pushing, and check GitHub Actions CI run
  status via gh CLI after git push. Invoke before every git push and immediately after pushing
  to main or PR branches.
---

# Pre-Push CI Validator

Mirror `.github/workflows/ci.yml` locally based on which ShopKart modules changed, block pushes on any lint/test/build failure, and verify the resulting GitHub Actions workflow run after pushing.

## When to Use

- Before pushing commits that touch `frontend/`, `backend/`, or `.github/workflows/ci.yml`.
- After `git push origin <branch>` to confirm `.github/workflows/ci.yml` (`ShopKart CI/CD Pipeline`) passes for the pushed commit SHA.

## Workflow Steps

1. **Detect changed modules against `origin/<branch>` (falling back to `origin/main` for new branches) plus working-tree changes:**
   ```powershell
   $branch = git branch --show-current
   git show-ref --verify --quiet "refs/remotes/origin/$branch"
   $baseRef = if ($LASTEXITCODE -eq 0) { "origin/$branch" } else { "origin/main" }
   git diff --name-only "$baseRef..HEAD"
   git status --short
   ```
   Determine scope:
   - **Frontend touched** (`frontend/**` or `.github/workflows/ci.yml`): run `frontend-build` checks.
   - **Backend touched** (`backend/**` or `.github/workflows/ci.yml`): run `backend-verify` checks.

2. **Run local Frontend CI checks (`frontend/package.json` & `.github/workflows/ci.yml`):**
   ```powershell
   Push-Location frontend
   npm run lint
   if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Frontend oxlint failed" }
   node --test src/test/*.mjs
   if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Frontend .mjs test suite failed" }
   npm run build
   if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Frontend Vite build failed" }
   Pop-Location
   ```

3. **Run local Backend CI checks (`backend/pom.xml` & `.github/workflows/ci.yml`):**
   - Full CI-equivalent check (Enforcer, Checkstyle `backend/checkstyle.xml`, compile, Surefire, Failsafe, JaCoCo `backend/target/site/jacoco/`):
     ```powershell
     Push-Location backend
     .\mvnw.cmd -B clean verify
     if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Backend mvnw clean verify failed" }
     Pop-Location
     ```
     *(Bash/Linux/macOS: `cd backend && ./mvnw -B clean verify`)*
   - Fast unit/Checkstyle pre-check (when iterating before full `verify`):
     ```powershell
     Push-Location backend
     mvn test
     if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Backend mvn test failed" }
     Pop-Location
     ```

4. **After `git push`, verify GitHub Actions workflow status:**
   Record pushed SHA first:
   ```powershell
   $headSha = git rev-parse HEAD
   ```
   Check if `gh` CLI is installed and authenticated:
   ```powershell
   if (Get-Command gh -ErrorAction SilentlyContinue) {
     gh auth status *> $null
     if ($LASTEXITCODE -eq 0) {
       gh run list -L 3 --json databaseId,workflowName,headSha,status,conclusion,url
     } else {
       Write-Output "UNVERIFIED: gh CLI is not authenticated; check GitHub Actions manually for SHA $headSha"
     }
   } else {
     Write-Output "UNVERIFIED: gh CLI not installed; check GitHub Actions manually for SHA $headSha"
   }
   ```
   Confirm a matching run has `headSha == $headSha`, `status == "completed"`, and `conclusion == "success"` before reporting CI as green.

## Guardrails

- **Abort the push immediately** if `npm run lint`, `node --test src/test/*.mjs`, `npm run build`, `mvn test`, or `./mvnw -B clean verify` fails; surface the exact failing file, Checkstyle rule, or test method.
- **Never skip quality gates** (`-DskipTests`, `-Dmaven.test.skip=true`, `-Dcheckstyle.skip=true`).
- **Never report CI as green** unless `gh run list` shows a completed run (`conclusion == "success"`) whose `headSha` matches the latest pushed `git rev-parse HEAD` SHA. If `gh` is unavailable or unauthenticated, report CI status as `UNVERIFIED` with the commit SHA.

## Expected Output

- Changed-module detection (`frontend/`, `backend/`, or both).
- Exact pass/fail results for each mirrored CI step (`oxlint`, `node --test src/test/*.mjs`, `vite build`, `mvnw clean verify` / `mvn test`).
- Pushed `HEAD` commit SHA and `gh run list -L 3` status + workflow URL (or explicit `UNVERIFIED` notice if `gh` CLI is absent/unauthenticated).
