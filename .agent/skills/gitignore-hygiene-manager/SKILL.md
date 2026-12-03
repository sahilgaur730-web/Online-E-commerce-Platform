---
name: gitignore-hygiene-manager
description: >-
  Audit ShopKart tracked and untracked files against .gitignore, frontend/.gitignore, and
  backend/.gitignore for node_modules/, dist/, backend/target/, .env*, IDE folders (.vscode/,
  .idea/), OS metadata, temporary screenshots/logs, and .agent/skills/. Safely add missing
  ignore rules without duplicating entries or deleting local files. Invoke when cleaning up
  untracked clutter or checking repository ignore hygiene.
---

# Gitignore Hygiene Manager

Keep ShopKart Git history free of build artifacts, local secrets, IDE/OS clutter, and temporary logs while preserving all local working files and existing `.gitignore` rules.

## When to Use

- `git status -u` shows untracked build outputs, logs, `.env*` files, OS/IDE files, temporary screenshots, or `.agent/` paths.
- Auditing whether tracked files accidentally match ignore patterns (e.g., `frontend/dist/`, `backend/target/`, `node_modules/`, `backend/uploads/`, `.next/`, `tsconfig.tsbuildinfo`).
- Updating root `.gitignore`, `frontend/.gitignore`, or `backend/.gitignore` safely without duplicates.

## Workflow Steps

1. **Audit untracked and tracked files against ignore rules:**
   ```powershell
   git status -u
   # Check if any already-tracked files match .gitignore patterns:
   git ls-files -i -c --exclude-standard
   ```
   Verify coverage in root `.gitignore` (plus `frontend/.gitignore` and `backend/.gitignore`) for:
   - Frontend/Node: `node_modules/`, `dist/`, `dist-ssr/`, `*.local`, `coverage/`, `.eslintcache`
   - Backend/Java: `target/` (`backend/target/`), `out/`, `build/`, `*.class`, `*.jar`, `*.war`, `uploads/` (`backend/uploads/`)
   - Secrets/Env: `.env`, `.env.*`, `*.env`, `.env.local`, `!.env.example`, `*.pem`, `*.key`, `*.p12`, `*.jks`, `*credentials*.json`, `secrets.*`
   - IDE & OS: `.vscode/`, `.idea/`, `*.iml`, `.DS_Store`, `Thumbs.db`, `Desktop.ini`
   - Logs & Temp files: `*.log`, `logs/`, `hs_err_pid*`, `replay_pid*`, temporary screenshots (`playwright-report/`, `test-results/`, `*.tmp`)
   - Root Next.js/Prisma (present in repo root): `.next/`, `next-env.d.ts`, `src/generated/prisma/`, `tsconfig.tsbuildinfo`

2. **Handle `.agent/` vs `.agents/` explicitly:**
   Root `.gitignore` currently ignores `.agents/` but does **not** ignore `.agent/`, while `.agent/skills/` contains both tracked (`git ls-files .agent/skills`) and untracked skills. **Explicitly ask the user** whether `.agent/skills/` should be:
   - **Kept local** (add `.agent/skills/` or `.agent/` to `.gitignore` — noting that already-tracked files under `.agent/skills/` remain tracked until untracked with `git rm --cached` after explicit user confirmation), or
   - **Committed to GitHub** as shared workspace skills.

3. **Add missing standard ignore rules cleanly (no duplicates):**
   Compare candidate rules against existing lines in `.gitignore`, `frontend/.gitignore`, and `backend/.gitignore` before editing. Append only genuinely missing patterns under the matching existing section header, preserving all existing comments, negations (`!.env.example`, `!.vscode/extensions.json`), and rules.

4. **Untrack accidentally committed artifacts (only after confirmation):**
   If `git ls-files -i -c --exclude-standard` finds tracked build/local artifacts:
   - List the exact tracked paths to the user and ask for explicit confirmation.
   - Only after confirmation, untrack from Git index without touching disk:
     ```powershell
     git rm --cached -r <path>
     ```

## Guardrails

- **Never delete local files from disk** when fixing tracked build artifacts; only use `git rm --cached` after explicit user confirmation.
- **Preserve all existing custom `.gitignore` comments, negations, and rules**; never overwrite `.gitignore` wholesale or introduce duplicate patterns.
- **Never auto-ignore `.agent/skills/` or `docs/screenshots/`** without asking the user first (e.g., `docs/screenshots/*.png` may be intentionally embedded in `README.md`).

## Expected Output

- Audit report of `git status -u` and `git ls-files -i -c --exclude-standard` across root, `frontend/`, and `backend/`.
- Exact list of any missing `.gitignore` patterns (without duplicates) or tracked artifacts needing `git rm --cached` confirmation.
- Explicit prompt asking whether `.agent/skills/` should be gitignored locally or committed to GitHub.
