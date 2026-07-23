# JoeRoom Agent Guidance and Safe Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Codex durable JoeRoom safety rules and one command that verifies the two local, isolated backend test suites.

**Architecture:** A root `AGENTS.md` supplies project context and safety rules to every coding task. A PowerShell script owns the safe test command so ordinary work has one unambiguous verification entry point. The selected tests choose their own temporary SQLite files before importing the backend.

**Tech Stack:** Markdown, PowerShell 5+, Python virtual environment, pytest, FastAPI test client, SQLite.

## Global Constraints

- Do not alter application behaviour, billing logic, database schema, production data, packaging, or existing tests.
- Do not read, modify, copy, or commit `%LOCALAPPDATA%\JoeRoom\database\JoeRoom.db`.
- Keep `backend/server.py` as the primary backend file and `backend/database.py` as its persistence helper.
- Never stage databases, backups, real-data workbooks, credentials, OAuth files, or build output.
- Preserve frozen billing snapshots, continuous purchasing, manual `Print BILLS` reconciliation, ambiguity blocking, and credits.
- Do not use `test_iteration_4.py` or `test_iteration_5.py` for safe local verification because they can contact an external backend.
- Normal verification must not build an installer or start Electron.

---

## File structure

- Create: `AGENTS.md` — durable guidance for Codex and subagents.
- Create: `scripts/verify-safe.ps1` — safe focused-backend verification command.

### Task 1: Add durable JoeRoom agent guidance

**Files:**
- Create: `AGENTS.md`

**Interfaces:**
- Consumes: existing repository structure, `docs/04 - Developer Guide.md`, and `backend/pytest.ini`.
- Produces: project-wide safety and verification instructions.

- [ ] **Step 1: Confirm the file does not already exist**

Run:

```powershell
Test-Path AGENTS.md
```

Expected: `False`.

- [ ] **Step 2: Create `AGENTS.md` with this content**

```markdown
# JoeRoom agent guide

## Project map

- `frontend/` is the React touch-screen interface.
- `backend/server.py` contains FastAPI routes and business logic.
- `backend/database.py` contains SQLite paths, SQLModel models, compatibility migrations, and the collection-style persistence helper.
- `electron/` starts the local backend and presents the desktop app.
- `docs/` contains committee and technical documentation.

## Safety boundaries

- JoeRoom is local-first. Normal source work must never read, modify, copy, or commit the installed committee database at `%LOCALAPPDATA%\JoeRoom\database\JoeRoom.db`.
- Do not stage database files, backups, real-data workbooks, credentials, OAuth files, `.env` files, generated builds, or installers.
- Preserve unrelated working-tree changes. Inspect the current diff before editing and before committing.
- Keep `backend/server.py` primary and `backend/database.py` as its helper. Do not redesign or broadly refactor unless the user explicitly asks.
- Identify the active backend, port, and database when diagnosing runtime behaviour; a frontend build or packaged executable is not proof that source changes are loaded.

## Billing rules

- Preserve immutable frozen billing-cycle snapshots and allow purchases after a freeze.
- The completed Master workbook's `Print BILLS` worksheet supplies official totals through manual preview and import.
- Block unknown, duplicate, ambiguous, and missing employee matches; never guess a name match.
- Negative totals remain credits.
- Every $5.00 item maps by price to two $2.50 ticks; never key that rule to a product name.

## Verification

- For routine local backend changes, run `powershell -ExecutionPolicy Bypass -File .\scripts\verify-safe.ps1` from the repository root.
- That command runs only `backend/tests/test_billing_cycles.py` and `backend/tests/test_qol_updates.py`. Each suite chooses its own temporary SQLite database before importing the application.
- Do not run `backend/tests/test_iteration_4.py` or `backend/tests/test_iteration_5.py` as a safe local check because they can target an external backend.
- Frontend work also needs `npm run build` from `frontend/` when dependencies are available.
- Packaging, installer installation, and installed-app smoke tests are release steps. Run them only when the user asks for a release or beta build.

## Model and subagent routing

- Keep the main task on Terra with medium effort and standard speed unless the user or task requires otherwise.
- Use Luna, when available, only for clear, repeatable, low-risk work.
- Use Terra for ordinary investigation and focused implementation.
- Use Sol for billing or database decisions, multi-file integration, unclear bugs, and final review.
- Parallelize only independent read-only investigation or isolated worktrees. Never let concurrent writers touch the same files or a live database.
```

- [ ] **Step 3: Verify the safe-command and external-test boundaries**

Run:

```powershell
rg -n "verify-safe|test_iteration_4|test_iteration_5|LOCALAPPDATA" AGENTS.md
```

Expected: matches for all four terms.

- [ ] **Step 4: Review the new guidance**

Run:

```powershell
git diff --check -- AGENTS.md
git diff -- AGENTS.md
```

Expected: no whitespace errors and only the agent-guidance file in the diff.

- [ ] **Step 5: Commit the guidance**

```powershell
git add -- AGENTS.md
git commit -m "Add JoeRoom agent guidance"
```

### Task 2: Add the safe focused-backend verification command

**Files:**
- Create: `scripts/verify-safe.ps1`

**Interfaces:**
- Consumes: `backend\venv\Scripts\python.exe`, `backend/tests/test_billing_cycles.py`, and `backend/tests/test_qol_updates.py`.
- Produces: exit code `0` only when both safe local suites pass.

- [ ] **Step 1: Confirm the command is not already present**

Run:

```powershell
Test-Path scripts\verify-safe.ps1
```

Expected: `False`.

- [ ] **Step 2: Create `scripts/verify-safe.ps1` with this content**

```powershell
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$python = Join-Path $repoRoot 'backend\venv\Scripts\python.exe'

if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
    throw "JoeRoom backend virtual environment was not found at '$python'. See docs/04 - Developer Guide.md before running this check."
}

Push-Location (Join-Path $repoRoot 'backend')
try {
    & $python -m pytest tests\test_billing_cycles.py tests\test_qol_updates.py -n 0
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
}
finally {
    Pop-Location
}
```

- [ ] **Step 3: Run the command and verify the selected suites pass**

Run from the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\verify-safe.ps1
```

Expected: pytest runs only the two named local suites, reports passing tests, and PowerShell returns exit code `0`.

- [ ] **Step 4: Prove the command excludes external-backend tests**

Run:

```powershell
rg -n "test_iteration|test_billing_cycles|test_qol_updates" scripts\verify-safe.ps1
```

Expected: matches for `test_billing_cycles` and `test_qol_updates`, with no `test_iteration` match.

- [ ] **Step 5: Review the final change set**

Run:

```powershell
git diff --check
git status --short
git diff -- AGENTS.md scripts\verify-safe.ps1
```

Expected: no whitespace errors; only `AGENTS.md` and `scripts/verify-safe.ps1` are uncommitted project changes.

- [ ] **Step 6: Commit the safe verification command**

```powershell
git add -- scripts/verify-safe.ps1
git commit -m "Add safe backend verification command"
```
