---
name: secret-and-hygiene-guard
description: >-
  Run a pre-commit security and code hygiene scan across git diff, git diff --cached, and
  untracked files in ShopKart to catch leaked .env files, JWT/database/Razorpay secrets,
  hardcoded credentials in frontend/src/api/client.js or LoginModal.jsx, stray console.log or
  System.out.println debug statements, dead code, and oversized artifacts. Invoke before
  staging or committing any changes.
---

# Secret & Hygiene Guard

Scan unstaged diffs, staged diffs, and untracked files in ShopKart for credential leaks, stray debug code, commented-out dead code, and accidental binary/build artifacts before committing.

## When to Use

- Before running `git add` or `git commit` on any ShopKart change.
- After editing auth, payment, API, or config files (`frontend/src/api/client.js`, `frontend/src/components/LoginModal.jsx`, `frontend/src/components/Navbar.jsx`, `frontend/src/context/AuthContext.jsx`, `frontend/vite.config.js`, `backend/src/main/java/com/shopkart/service/PaymentService.java`, `backend/src/main/resources/application*.yml`).
- When new untracked files (`.agent/skills/`, `docs/screenshots/`, `frontend/src/test/*.mjs`) appear in `git status -u`.

## Workflow Steps

1. **Enumerate all pending changes (unstaged, staged, and untracked):**
   ```powershell
   git status -u
   git ls-files --others --exclude-standard
   ```
   Check for forbidden local secret files (`.env`, `.env.local`, `.env.production`, `*.pem`, `*.key`, `*.p12`, `*.jks`, `secrets.*`, `*credentials*.json`). Only safe template files (`.env.example`, `backend/.env.example`, `frontend/.env.example`) may be committed.

2. **Scan added lines in `git diff`, `git diff --cached`, and untracked text files for secrets:**
   Inspect `+` lines in diffs and all untracked text files for secret patterns, printing only `<source>: <file>:<line> [REDACTED <pattern>]` (never echo raw secret values):
   ```powershell
   $secretPattern = '(JWT_SECRET|DB_PASSWORD|SPRING_DATASOURCE_PASSWORD|RAZORPAY_KEY_SECRET|PAYMENT_SANDBOX_SECRET|PAYMENT_WEBHOOK_SECRET|RAZORPAY_WEBHOOK_SECRET|CLOUDINARY_API_SECRET|AWS_SECRET_ACCESS_KEY|REDIS_PASSWORD|rzp_live_|rzp_test_|sk_live_|sk_test_|ghp_|github_pat_|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY|Bearer eyJ[A-Za-z0-9_-]+|(?:jdbc:)?postgres(?:ql)?://[^\s:@/]+:[^\s@/]+@|VITE_[A-Z0-9_]*SECRET)'
   $binaryExts = @('.png','.jpg','.jpeg','.gif','.webp','.ico','.pdf','.zip','.jar','.class','.exe','.dll','.woff','.woff2')

   function Scan-DiffForPattern($diffArgs, $label, $pattern, $redact) {
     $file = ''; $line = 0
     & git @diffArgs | ForEach-Object {
       if ($_ -match '^\+\+\+ b/(.+)$') { $file = $Matches[1] }
       elseif ($_ -match '^@@ -\d+(?:,\d+)? \+(\d+)') { $line = [int]$Matches[1] - 1 }
       elseif ($_ -match '^\+(?!\+\+)(.*)$') {
         $line++
         $text = $Matches[1]
         if ($text -match $pattern) {
           if ($redact) { "$label`: $file`:$line [REDACTED SECRET MATCH]" }
           else { "$label`: $file`:$line -> $($text.Trim())" }
         }
       }
     }
   }

   Scan-DiffForPattern @('diff','-U0') 'unstaged' $secretPattern $true
   Scan-DiffForPattern @('diff','--cached','-U0') 'staged' $secretPattern $true

   git ls-files --others --exclude-standard | ForEach-Object {
     if ((Test-Path $_ -PathType Leaf) -and ($binaryExts -notcontains [IO.Path]::GetExtension($_).ToLower())) {
       Select-String -Path $_ -Pattern $secretPattern | ForEach-Object {
         "untracked: $($_.Path):$($_.LineNumber) [REDACTED SECRET MATCH]"
       }
     }
   }
   ```
   Also inspect `frontend/src/components/LoginModal.jsx`, `frontend/src/context/AuthContext.jsx`, and `frontend/src/api/client.js` to verify any demo/test credentials remain gated behind `import.meta.env.DEV` and are never exposed in production bundles.

3. **Scan for stray debug statements and dead code across `git diff`, `git diff --cached`, and untracked files:**
   ```powershell
   $debugPattern = '(console\.log|console\.debug|\bdebugger\b|System\.out\.println|System\.err\.println|printStackTrace\(\))'
   Scan-DiffForPattern @('diff','-U0') 'unstaged' $debugPattern $false
   Scan-DiffForPattern @('diff','--cached','-U0') 'staged' $debugPattern $false
   git ls-files --others --exclude-standard | ForEach-Object {
     if ((Test-Path $_ -PathType Leaf) -and ($binaryExts -notcontains [IO.Path]::GetExtension($_).ToLower())) {
       Select-String -Path $_ -Pattern $debugPattern | ForEach-Object {
         "untracked: $($_.Path):$($_.LineNumber) -> $($_.Line.Trim())"
       }
     }
   }
   ```
   Inspect flagged hunks and untracked files for multi-line commented-out dead code blocks (`// ...` or `/* ... */`). Note: `CONTRIBUTING.md` mandates SLF4J (`log.info`/`log.warn`/`log.error`) instead of `System.out.println` in `backend/`.

4. **Check for oversized binary or build artifacts (untracked, staged, and modified):**
   ```powershell
   $candidateFiles = @(
     git ls-files --others --exclude-standard
     git diff --cached --name-only --diff-filter=ACMR
     git diff --name-only --diff-filter=AM
   ) | Sort-Object -Unique
   $candidateFiles | ForEach-Object {
     if (Test-Path $_ -PathType Leaf) {
       $item = Get-Item $_
       if ($item.Length -gt 5MB) { "$($item.FullName) ($([math]::Round($item.Length / 1MB, 2)) MB)" }
     }
   }
   ```
   Verify no `node_modules/`, `frontend/dist/`, `backend/target/`, `*.jar`, `*.class`, `*.log`, `backend/uploads/`, or `.next/` artifacts are staged or untracked.

## Guardrails

- **Block staging and committing immediately** if any secret, `.env` value, private key, or hardcoded production credential is detected; unstage with `git restore --staged <file>` if already staged.
- **Always redact detected secret values** in terminal output, logs, and reports (show file path, line number, and a redacted label only — never echo the raw token, key, or password).
- **Do not silence findings:** require explicit cleanup of stray `console.log` / `System.out.println` statements and dead code before proceeding.

## Expected Output

- Scan scope summary (`git diff`, `git diff --cached`, untracked files).
- Pass/fail breakdown for: Secrets & `.env` files, Debug statements & dead code, and Artifact size/build-output check (with all secret matches redacted).
- Clear **PASS (safe to stage/commit)** or **BLOCKED (remediation required)** verdict.
