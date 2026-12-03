---
name: git-safe-commit-push
description: >-
  Orchestrate clean, safe Git commits and pushes for the ShopKart repository on main or
  feature/*, bugfix/*, and chore/* branches. Inspects branch, untracked files, and diffs,
  stages verified paths into logical Conventional Commits, syncs with origin via fetch and
  pull --rebase, pushes to origin, and verifies a clean working tree. Invoke whenever ready
  to commit and push local ShopKart changes safely.
---

# Git Safe Commit & Push

Stage reviewed ShopKart changes into logical Conventional Commits, rebase cleanly onto `origin/<branch>` if needed, push to GitHub, and verify final repository cleanliness.

## When to Use

- Committing and pushing verified edits across `frontend/`, `backend/`, `.github/workflows/ci.yml`, `README.md`, `docs/`, or `.agent/skills/`.
- Splitting mixed working-tree edits (e.g., backend Java services, frontend React components, tests, and docs) into separate, focused commits.
- Syncing `main` (or `feature/*`, `bugfix/*`, `chore/*` per `CONTRIBUTING.md`) with `origin` before pushing.

## Workflow Steps

1. **Inspect active branch, working tree, and diff summary:**
   ```powershell
   $branch = git branch --show-current
   if (-not $branch) { throw "Detached HEAD detected; checkout main or a feature/*/bugfix/*/chore/* branch first." }
   git status -u
   git diff --stat
   git diff --cached --stat
   ```
   Review every modified, staged, and untracked file individually. Run `secret-and-hygiene-guard` and `pre-push-ci-validator` before creating commits.

2. **Group and stage verified files intentionally:**
   Stage only reviewed, related paths per logical commit (never stage build outputs, `.env*`, or unreviewed untracked files):
   ```powershell
   # Example: separate backend fix, frontend fix, tests, and docs/CI commits
   git add backend/src/main/java/com/shopkart/service/OrderService.java backend/src/main/java/com/shopkart/service/PaymentService.java
   ```

3. **Commit using ShopKart Conventional Commits:**
   Follow `CONTRIBUTING.md` format (`feat`, `fix`, `sec`, `refactor`, `test`, `docs`, `chore`):
   ```powershell
   git commit -m "<type>(<scope>): <short summary>"
   if ($LASTEXITCODE -ne 0) { throw "git commit failed; fix errors before continuing." }
   ```
   Repeat steps 2–3 for each distinct logical change group until all intended changes are committed.

4. **Fetch and rebase onto remote if ahead, then push:**
   ```powershell
   $branch = git branch --show-current
   if (-not $branch) { throw "Detached HEAD detected; aborting push." }
   git fetch origin
   if ($LASTEXITCODE -ne 0) { throw "git fetch origin failed." }
   git show-ref --verify --quiet "refs/remotes/origin/$branch"
   if ($LASTEXITCODE -eq 0) {
     git status -sb
     git pull --rebase origin $branch
     if ($LASTEXITCODE -ne 0) { throw "Rebase failed or hit a conflict; resolve manually before running git rebase --continue or pushing." }
     git push origin $branch
   } else {
     git push -u origin $branch
   }
   if ($LASTEXITCODE -ne 0) { throw "git push origin $branch failed." }
   ```

5. **Verify clean working tree and print commit hashes:**
   ```powershell
   git status
   git log -n 3 --oneline
   ```

## Guardrails

- **Never run `git add -A` or `git add .` blindly** without first inspecting `git status -u` and confirming every untracked path is safe to track.
- **Never run `git push --force`** (or `--force-with-lease` on `main`) or bypass hooks with `--no-verify`.
- **Stop immediately on rebase conflicts:** if `git pull --rebase` reports a merge/rebase conflict, halt and ask the user for manual resolution before running `git rebase --continue` or pushing.

## Expected Output

- Active branch name and grouped list of staged files per Conventional Commit.
- Commit hashes and subjects from `git log -n 3 --oneline`.
- Confirmation of `git push origin <branch>` success and final `git status` state.
