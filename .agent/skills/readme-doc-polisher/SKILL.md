---
name: readme-doc-polisher
description: >-
  Audit and polish ShopKart documentation (README.md and docs/ARCHITECTURE.md) by scanning for
  Placeholder, TODO, or leftover HTML comment stubs, drafting team contribution bullets from git
  history and real repository modules, and verifying Markdown links and formatting. Use when
  preparing README.md or docs/ARCHITECTURE.md for submission, viva, or release.
---

# README & Documentation Polisher

Keep `README.md` and `docs/ARCHITECTURE.md` accurate, placeholder-free, and synchronized with ShopKart's actual codebase and git history.

## When to Use

- Replacing `Placeholder`, `TODO`, or `<!-- Placeholder: ... -->` stubs in `README.md` (such as `## 🖼 UI/UX Screenshots` or `## 👥 Team Members & Contributions`).
- Auditing `README.md` and `docs/ARCHITECTURE.md` before a viva, evaluation, or release.
- Verifying that documented commands, ports, module paths, and Markdown links match the actual repository files.

## Workflow Steps

1. **Scan for placeholders and stale stubs:**
   Search `README.md` and `docs/ARCHITECTURE.md` for `Placeholder`, `TODO`, `TBD`, `FIXME`, bracketed stubs (`*[...]`), and HTML comments (`<!-- ... -->`) using case-sensitive matching so lowercase prose (e.g., `safe placeholders`) does not cause noise:
   ```powershell
   Select-String -Path README.md, docs/ARCHITECTURE.md -CaseSensitive -Pattern "Placeholder|TODO|TBD|FIXME|<!--|\*\["
   ```
2. **Inspect git history safely (non-blocking):**
   Always pass `HEAD` to `git shortlog` so non-interactive shells never hang waiting on stdin:
   ```bash
   git shortlog -sn HEAD
   git log --stat -n 20 HEAD
   ```
   Cross-reference commits against actual repository modules:
   - Backend: `backend/src/main/java/com/shopkart/{common,config,controller,dto,entity,exception,init,model,repository,security,service}` and `backend/src/main/resources/db/migration/V1__*.sql`..`V4__*.sql`
   - Frontend: `frontend/src/{api/client.js,context,components,pages,data,utils,test}`
   - E2E & CI: `e2e/*.mjs`, `.github/workflows/ci.yml`, `docker-compose.yml`
3. **Draft and confirm team contributions:**
   Draft concrete contribution bullets grounded only in observed modules and commits. If commit counts are heavily skewed or author identities do not clearly separate team members' roles (e.g., one author has ~40 commits and others have 1 commit each), **pause and ask the user** to confirm role/module assignments before overwriting `## 👥 Team Members & Contributions`.
4. **Verify Markdown links, diagrams, and commands:**
   - Confirm every relative link target in `README.md` and `docs/ARCHITECTURE.md` exists on disk (e.g., `docs/ARCHITECTURE.md`, `CONTRIBUTING.md`, `LICENSE`, `.github/workflows/ci.yml`, `backend/src/main/resources/db/migration/V1__init_schema.sql` through `V4__constraints_indexes_and_sku.sql`, and any `docs/screenshots/*.png` images).
   - Check Mermaid fenced blocks (`flowchart`, `erDiagram`, `sequenceDiagram`) for balanced backticks and valid labels.
   - Verify CLI commands match root `mvnw.cmd` / `./mvnw`, `backend/pom.xml`, and `frontend/package.json`.
5. **Apply edits and re-scan:**
   Update `README.md` and/or `docs/ARCHITECTURE.md` with targeted edits, then re-run the placeholder regex scan to confirm zero unintended stubs remain.

## Guardrails

- **Never fabricate features, metrics, endpoints, or team contributions** not verified in the repository.
- **Never hang on `git shortlog -sn` without `HEAD`** in automated shells.
- **Ask for confirmation** if git commit history does not clearly distinguish each team member's ownership.
- **Do not add or keep broken image links** (e.g., pointing to missing files in `docs/screenshots/`).

## Expected Output

- Cleanly updated `README.md` and/or `docs/ARCHITECTURE.md` with verified relative links and accurate module/command references.
- A summary of resolved placeholders, verified links, and any explicit confirmation requests for ambiguous team member roles.
