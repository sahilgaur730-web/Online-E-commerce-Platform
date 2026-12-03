---
name: github-actions-triage
description: >-
  Pull and diagnose failed GitHub Actions runs for ShopKart CI/CD Pipeline (.github/workflows/ci.yml)
  using gh CLI (gh run list -L 5, gh run view --log-failed), extract the failing job (backend-verify
  or frontend-build), step, exit code, file/line, and stack trace, and monitor post-fix runs.
  Invoke when a CI run fails on main or a PR, or to confirm a pushed fix passes on GitHub.
  If gh is missing or unauthenticated, immediately hand off to ci-local-reproducer.
---

# GitHub Actions Triage

Quickly pull, inspect, and diagnose failing `.github/workflows/ci.yml` (`ShopKart CI/CD Pipeline`) runs via `gh` CLI without guessing, and verify post-fix runs reach `conclusion: success`.

## When to Use

- A GitHub Actions run for `ShopKart CI/CD Pipeline` (`.github/workflows/ci.yml`) fails on `main` or a pull request targeting `main`.
- You need the exact failing job (`backend-verify` or `frontend-build`), step name, exit code, and stack trace before debugging.
- A fix has been pushed and you need to monitor the triggered workflow run (`gh run watch` / `gh run list -L 3`) until completion.

## Workflow Steps

1. **Verify `gh` CLI availability and authentication first:**
   ```powershell
   if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
     Write-Output "HANDOFF: gh CLI is not installed. Switch to ci-local-reproducer for commit $(git rev-parse HEAD)."
     return
   }
   gh auth status *> $null
   if ($LASTEXITCODE -ne 0) {
     Write-Output "HANDOFF: gh CLI is not authenticated. Switch to ci-local-reproducer for commit $(git rev-parse HEAD)."
     return
   }
   ```
   *(If `gh` is missing or unauthenticated, stop triage immediately and hand off to `ci-local-reproducer`.)*

2. **List recent runs on the active branch:**
   ```powershell
   $branch = git branch --show-current
   if ($branch) {
     gh run list --workflow=ci.yml --branch $branch -L 5 --json databaseId,workflowName,displayTitle,headBranch,headSha,status,conclusion,createdAt,url
   } else {
     gh run list --workflow=ci.yml -L 5 --json databaseId,workflowName,displayTitle,headBranch,headSha,status,conclusion,createdAt,url
   }
   ```
   If `HEAD` is detached or the branch has no workflow runs yet, fall back to `gh run list -L 5`.

3. **Pull failed logs and job/step breakdown for the target `<run-id>`:**
   ```powershell
   gh run view <run-id> --json jobs
   gh run view <run-id> --log-failed
   ```
   Use `--json jobs` for job/step `status` and `conclusion`, and `--log-failed` for the step exit code (`Process completed with exit code <N>`) and stack trace.

4. **Extract and classify the exact failure context:**
   - **Workflow & Job:** `ShopKart CI/CD Pipeline` -> `backend-verify` (`Backend Build, Checkstyle, Tests & JaCoCo`) or `frontend-build` (`Frontend Lint, Tests & Vite Build`).
   - **Step & Exit Code:** Exact failing step name (e.g., `Grant execute permission for Maven Wrapper`, `Build, Checkstyle, Test & Generate JaCoCo Report`, `Install Frontend Dependencies`, `Run Frontend Lint Verification`, `Run All Frontend Automated Tests`, `Build Frontend (Vite)`) and exit code.
   - **Location & Root Trace:** File/line reference (e.g., `backend/checkstyle.xml` rule, `backend/target/surefire-reports/`, `frontend/src/test/*.mjs`, `oxlint`, or Vite bundle error) and root-cause stack trace.
   - **Route next step:**
     - Code, Checkstyle, test, `oxlint`, or Vite error -> hand off to `ci-local-reproducer` + `maven-vite-build-debugger`.
     - Runner/action/YAML/path/cache/permission error (e.g., `working-directory`, wrapper permission, `setup-node`, `cache`, or `upload-artifact` failure) -> hand off to `workflow-yaml-auditor`.

5. **Monitor the post-fix run after pushing:**
   ```powershell
   $headSha = git rev-parse HEAD
   gh run list --workflow=ci.yml -L 3 --json databaseId,headSha,status,conclusion,url
   gh run watch <new-run-id> --exit-status
   ```
   Confirm `headSha == $headSha`, `status == "completed"`, and `conclusion == "success"`.

## Guardrails

- **Never guess** the cause of a CI failure without reading actual `gh run view --log-failed` output or reproducing it locally.
- **Immediate handoff on missing `gh`:** If `gh` is not installed or not authenticated, immediately hand off to `ci-local-reproducer` with the current branch and `git rev-parse HEAD` SHA.
- **Protect secrets:** Never print, echo, or paste tokens (`GITHUB_TOKEN`, JWT secrets, DB credentials, Razorpay keys, or `.env` contents) into logs or summaries; redact any sensitive strings if present in runner output.

## Expected Output

- Triage summary containing: Run ID, workflow (`.github/workflows/ci.yml`), branch, `headSha`, failing job (`backend-verify` or `frontend-build`), failing step name, exit code, file/line reference, and concise root-cause stack trace.
- Explicit routing recommendation (`maven-vite-build-debugger`, `workflow-yaml-auditor`, or immediate handoff to `ci-local-reproducer` when `gh` is unavailable).
- Post-fix verification result showing `status: completed` and `conclusion: success` for the pushed commit SHA.
