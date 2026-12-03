---
name: workflow-yaml-auditor
description: >-
  Audit and fix .github/workflows/*.yml (especially .github/workflows/ci.yml) for runner-only
  failures: deprecated GitHub Action versions (e.g., upload-artifact@v3), broken working-directory
  or chmod wrapper paths, Maven/npm cache keys, Node/JDK version drift against frontend/package.json
  and backend/pom.xml, branch triggers, least-privilege permissions, and secret hygiene. Invoke when
  CI fails in workflow setup/steps or before modifying .github/workflows/.
---

# Workflow YAML Auditor

Catch and fix `.github/workflows/*.yml` misconfigurations that break on `ubuntu-latest` runners or drift from `backend/pom.xml` and `frontend/package.json`.

## When to Use

- A CI failure occurs in workflow setup, wrapper permissions, caching, or artifact upload rather than application code.
- Before committing any edits to `.github/workflows/ci.yml` or adding new workflow files.
- Auditing ShopKart's GitHub Actions configuration for deprecated action versions, toolchain drift, or insecure permissions.

## Workflow Steps

1. **Inspect all workflow files and project manifests:**
   - Read `.github/workflows/ci.yml` (`ShopKart CI/CD Pipeline`) and any other files under `.github/workflows/`.
   - Read `backend/pom.xml` and `frontend/package.json` to establish ground-truth versions and paths.

2. **Check GitHub Actions versions for deprecations:**
   - Verify `actions/checkout`, `actions/setup-java`, `actions/setup-node`, `actions/cache`, and `actions/upload-artifact` are on supported major versions (`@v4` or newer; flag deprecated `@v2`/`@v3`, especially `actions/upload-artifact@v3`).

3. **Verify `working-directory`, shell paths, caches, and artifact paths:**
   - **`backend-verify`:**
     - Confirm `working-directory: backend` matches `./mvnw -B clean verify`.
     - Check wrapper paths and permissions: both root `./mvnw` (delegating to `backend/mvnw` with `-f backend/pom.xml`) and `backend/mvnw` exist and should be tracked as `100755` (`git ls-files --stage mvnw backend/mvnw`). Ensure any `chmod +x` step targets existing wrapper paths (never leave an unguarded `chmod +x` against a non-existent path, since GitHub Actions bash runs with `set -e`).
     - Confirm Maven cache path `~/.m2/repository` and key `${{ runner.os }}-maven-${{ hashFiles('**/pom.xml') }}`.
     - Confirm JaCoCo upload path `backend/target/site/jacoco/` matches `jacoco-maven-plugin` output.
   - **`frontend-build` (dual-root guard):**
     - Note that the repo root also has a separate `package.json` / `package-lock.json` (Next.js/Prisma). Confirm every frontend step sets `working-directory: frontend` for `npm ci`, `npm run lint`, `node --test src/test/*.mjs`, and `npm run build` so CI does not run against the root manifest.
     - Confirm `setup-node@v4` uses `cache: 'npm'` and `cache-dependency-path: frontend/package-lock.json`.

4. **Check toolchain alignment, triggers, permissions, and secrets:**
   - **Java:** `setup-java@v4` `java-version: '17'` (`temurin`) must satisfy `backend/pom.xml` (`<java.version>17</java.version>`, `<release>17</release>`).
   - **Node:** `setup-node@v4` `node-version: '20'` (latest `20.x`) must satisfy `frontend/package.json` (`"engines": { "node": "^20.19.0 || >=22.12.0" }`).
   - **Triggers:** Verify `on.push.branches` and `on.pull_request.branches` (currently `["main"]`) match intended CI coverage.
   - **Permissions & Secrets:** Ensure explicit least-privilege `permissions:` (e.g., `contents: read`) rather than omitted defaults or `write-all`, and verify all sensitive values use `${{ secrets.* }}` rather than plaintext literals.

5. **Validate YAML syntax and indentation before saving:**
   ```powershell
   # Validate YAML parseability via Ruby, real Python+PyYAML (skipping Windows Store 0.0.0.0 stub), or SnakeYAML from ~/.m2
   $snakeJar = Get-ChildItem -Recurse "$env:USERPROFILE\.m2\repository\org\yaml\snakeyaml" -Filter "snakeyaml-*.jar" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
   if (Get-Command ruby -ErrorAction SilentlyContinue) {
     ruby -e "require 'yaml'; YAML.load_file('.github/workflows/ci.yml'); puts 'YAML OK'"
   } elseif ((Get-Command python -ErrorAction SilentlyContinue) -and ((Get-Command python).Version.ToString() -ne '0.0.0.0')) {
     python -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml', encoding='utf-8')); print('YAML OK')"
   } elseif ($snakeJar) {
     $tmp = [System.IO.Path]::GetTempFileName() + '.java'
     [System.IO.File]::WriteAllText($tmp, 'import org.yaml.snakeyaml.Yaml; import java.nio.file.*; public class Y { public static void main(String[] a) throws Exception { new Yaml().load(Files.readString(Path.of(a[0]))); System.out.println("YAML OK"); } }', [System.Text.UTF8Encoding]::new($false))
     try { java -cp $snakeJar $tmp '.github/workflows/ci.yml' } finally { Remove-Item $tmp -ErrorAction SilentlyContinue }
   } else {
     throw "No YAML parser available (ruby, Python+PyYAML, or SnakeYAML jar in ~/.m2)"
   }
   git diff .github/workflows/
   ```

## Guardrails

- **Validate YAML indentation and syntax** before saving any `.github/workflows/*.yml` edit.
- **Never hardcode plaintext secrets**, tokens, passwords, or API keys in workflow files.
- **Never grant `permissions: write-all`** or unnecessary write scopes; enforce least-privilege (`contents: read` unless a job strictly requires another scope).

## Expected Output

- Categorized audit findings (`Runner-Breaking Bug`, `Deprecated Action`, `Toolchain/Path Drift`, `Permissions/Security`, `YAML Syntax`) with exact file and line numbers in `.github/workflows/ci.yml`.
- Any workflow YAML edits made (or explicit confirmation none were needed) plus YAML syntax validation result.
