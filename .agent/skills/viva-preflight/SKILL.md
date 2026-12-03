---
name: viva-preflight
description: >-
  Run a pre-demo ShopKart health check verifying Spring Boot backend (http://localhost:8080) and
  Vite frontend (http://localhost:5173) availability, zero critical browser console errors,
  presence of docs/ARCHITECTURE.md and backend/target/site/jacoco/index.html, and printing a
  one-screen Viva Readiness Checklist. Use right before a demo, evaluation, or viva.
---

# Viva & Demo Preflight Check

Perform a fast, non-destructive pre-demo readiness verification across runtime servers, browser console health, documentation, coverage artifacts, and git state.

## When to Use

- Immediately before a viva, live walkthrough, or project evaluation.
- After restarting local servers or pulling changes to confirm the full stack and demo artifacts are ready.

## Workflow Steps

1. **Check backend availability (`http://localhost:8080`):**
   Probe public catalog endpoints (and `/actuator/health`, which is permitted in `SecurityConfig.java` only when `dev` profile is active):
   ```powershell
   Invoke-WebRequest -Uri http://localhost:8080/api/products -UseBasicParsing -TimeoutSec 5
   Invoke-WebRequest -Uri http://localhost:8080/actuator/health -UseBasicParsing -TimeoutSec 5
   ```
   *(If down, note that `backend/src/main/resources/application.yml` has no default profile and requires `dev`.)*
2. **Check frontend availability (`http://localhost:5173`):**
   Probe `http://localhost:5173` (`frontend/vite.config.js` `server.port: 5173`) and confirm Vite proxies `/api` cleanly:
   ```powershell
   Invoke-WebRequest -Uri http://localhost:5173 -UseBasicParsing -TimeoutSec 5
   Invoke-WebRequest -Uri http://localhost:5173/api/categories -UseBasicParsing -TimeoutSec 5
   ```
3. **Check browser console health:**
   Load `http://localhost:5173` in the browser subagent (or headless browser if available) and confirm zero critical `console.error` messages, zero uncaught page exceptions, and zero failed `/api` network requests during initial hydration. If no browser tool is run, mark console health as `UNVERIFIED` rather than guessing.
4. **Verify required documentation and coverage artifacts exist:**
   Check exact repository paths and timestamps:
   ```powershell
   Get-Item README.md, docs/ARCHITECTURE.md, backend/target/site/jacoco/index.html | Select-Object FullName, LastWriteTime, Length
   ```
5. **Check git branch and uncommitted edits:**
   Run `git status --short` and `git rev-parse --short HEAD` so any local changes (e.g., `frontend/src/api/client.js`, `frontend/vite.config.js`) are known before demoing.
6. **Print the one-screen Viva Readiness Checklist:**
   Render a compact status table with direct file paths, URLs, and exact startup/fix commands for any failed item.

## Guardrails

- **Never kill unrelated running processes** on the workstation.
- **Report exact startup commands if a server is down:**
  - Backend (`dev` profile): `.\mvnw.cmd -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=dev` *(Linux/macOS: `./mvnw -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=dev`)*
  - Frontend: `npm --prefix frontend run dev`
  - JaCoCo report regeneration: `mvn -f backend/pom.xml test jacoco:report` *(or `.\mvnw.cmd -B clean verify` from repo root)*
- **Never report `PASS` for unexecuted checks** (e.g., browser console errors if no browser session ran).

## Expected Output

A compact one-screen **Viva Readiness Checklist** similar to:

```markdown
### Viva Readiness Checklist (Commit `<sha>` on `<branch>`)
| Check | Status | Target / Path / URL | Action if Needed |
|---|---|---|---|
| Backend API (`dev`) | PASS / FAIL | http://localhost:8080/api/products | `.\mvnw.cmd -f backend/pom.xml spring-boot:run -Dspring-boot.run.profiles=dev` |
| Frontend Dev Server | PASS / FAIL | http://localhost:5173 | `npm --prefix frontend run dev` |
| Browser Console Errors | PASS / UNVERIFIED / FAIL | http://localhost:5173 | Inspect DevTools Console on load |
| Architecture Doc | PASS / FAIL | docs/ARCHITECTURE.md | Verify file exists |
| JaCoCo Coverage Report | PASS / FAIL | backend/target/site/jacoco/index.html | `mvn -f backend/pom.xml test jacoco:report` |
| Git Working Tree | CLEAN / DIRTY | `git status --short` | Review or commit pending edits |
```
