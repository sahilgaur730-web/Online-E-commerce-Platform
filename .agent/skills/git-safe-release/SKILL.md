---
name: git-safe-release
description: >-
  Inspect git status and diffs (including frontend/src/api/client.js, frontend/vite.config.js,
  and docs), scan staged changes for hardcoded secrets or stray debug logs, draft a Conventional
  Commit message, push to the active branch, and re-verify a clean git status. Use whenever
  staging, committing, and pushing local ShopKart changes safely.
---

# Git Safe Release

Safely review, secret-scan, commit (using Conventional Commits), and push local ShopKart changes without leaking credentials or unintended build artifacts.

## When to Use

- Committing and pushing pending local edits (such as `frontend/src/api/client.js`, `frontend/vite.config.js`, `README.md`, `docs/ARCHITECTURE.md`, or `.agent/skills/`).
- Preparing a release commit on `main` or a `feature/*`, `bugfix/*`, `chore/*` branch per `CONTRIBUTING.md`.
- Performing a final diff hygiene and secret check before `git push`.

## Workflow Steps

1. **Inspect workspace state and diffs:**
   ```bash
   git status
   git branch --show-current
   git diff --stat
   git diff frontend/src/api/client.js frontend/vite.config.js
   ```
   Review every modified and untracked file individually. Check `.gitignore` to ensure `backend/target/`, `frontend/dist/`, `node_modules/`, `backend/uploads/`, `.env`, `.env.*`, and `*.log` are excluded.
2. **Stage specific paths intentionally:**
   Stage only reviewed files by explicit path:
   ```bash
   git add frontend/src/api/client.js frontend/vite.config.js
   ```
3. **Scan staged diff for secrets and debug leftovers:**
   Inspect added lines in `git diff --cached` for:
   - Secrets/credentials (`JWT_SECRET`, `rzp_live_`, `rzp_test_`, `sk_live_`, `sk_test_`, `ghp_`, `AKIA`, hardcoded passwords, private keys, `.env` values).
   - Stray debug output (`console.log`, `System.out.println`, `debugger`, `printStackTrace()`).
   - Unintended binary/build artifacts (`target/`, `dist/`, `*.jar`, `*.class`, `*.log`).
   ```powershell
   git diff --cached -U0 | Select-String -Pattern "^\+.*(JWT_SECRET=|rzp_live_|rzp_test_|sk_live_|sk_test_|ghp_|AKIA|BEGIN [A-Z ]*PRIVATE KEY|console\.log|System\.out\.println|printStackTrace|\bdebugger\b)"
   ```
4. **Run pre-commit verification for touched modules (from repository root):**
   - Frontend touched:
     ```powershell
     Push-Location frontend
     npm run lint; if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
     node --test src/test/*.mjs; if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
     npm run build
     Pop-Location
     ```
     *(Bash/POSIX alternative: `cd frontend && npm run lint && node --test src/test/*.mjs && npm run build && cd ..`)*
   - Backend touched: `.\mvnw.cmd -B clean verify` *(Linux/macOS: `./mvnw -B clean verify`)*
5. **Commit with Conventional Commits and push:**
   Follow `CONTRIBUTING.md` format (`feat|fix|sec|refactor|test|docs|chore(<scope>): <short summary>`):
   ```bash
   git commit -m "<type>(<scope>): <summary>"
   git push origin <active-branch>
   ```
6. **Re-verify clean state:**
   Run `git status` and `git log -n 1 --stat` to confirm the commit landed and no unintended modified/untracked files remain.

## Guardrails

- **Never run `git add .` or `git add -A` blindly.** Always stage explicit file paths after inspecting `git status` and `git diff`.
- **Never force-push (`--force` or `-f`)** or bypass verification hooks (`--no-verify`).
- **Stop immediately** if any secret, `.env` value, stray debug log, or unintended build artifact is detected in `git diff --cached`; unstage with `git restore --staged <file>` before proceeding.

## Expected Output

- Summary of scanned/staged files and secret-scan result.
- Conventional Commit hash and message pushed to `origin/<active-branch>`.
- Final `git status` confirmation showing a clean working tree (or explicitly listing intentionally uncommitted local files).
