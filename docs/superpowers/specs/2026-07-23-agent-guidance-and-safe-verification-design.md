# JoeRoom agent guidance and safe verification

## Purpose

Give coding agents a small, durable set of JoeRoom rules and one repeatable
local verification command. The workflow must protect committee data and avoid
legacy tests that can contact an external backend.

## Scope

This change adds:

1. A root `AGENTS.md` for project structure, safety boundaries, verification,
   and model-routing guidance.
2. A PowerShell verification command at `scripts/verify-safe.ps1`.

It does not change application behaviour, billing logic, database schema,
production data, packaging, or the existing tests.

## Agent guidance

`AGENTS.md` will state the following durable rules:

- JoeRoom is a local-first Electron, React, FastAPI, and SQLite application.
- `backend/server.py` remains the primary backend file and `database.py` is its
  persistence helper; unrelated refactors are out of scope.
- Installed committee data at `%LOCALAPPDATA%\JoeRoom\database\JoeRoom.db`
  must never be read, modified, copied, or committed by normal development
  work.
- Database files, backups, credentials, OAuth files, workbooks containing real
  data, and build output must never be staged accidentally.
- Billing changes must preserve frozen snapshots, continuous purchasing,
  manual `Print BILLS` reconciliation, ambiguity blocking, and credits.
- Use Terra for routine focused work and Sol for risky billing, data, and
  final-review work; use a lower-cost model only for clear, repeatable work
  when it is available.

## Safe verification command

`scripts/verify-safe.ps1` will:

1. Resolve the repository root and require `backend\venv\Scripts\python.exe`.
2. Run only `backend/tests/test_billing_cycles.py` and
   `backend/tests/test_qol_updates.py` with `-n 0`.
3. Exit non-zero when the virtual environment is absent or the tests fail.

Both selected suites assign an isolated, randomly named SQLite path in the
system temporary directory before importing the application. The script will
not set a database path itself, start Electron, build an installer, or alter
the installed database.

## Exclusions

- `test_iteration_4.py` and `test_iteration_5.py` are excluded because they
  target an externally configured backend and are not safe local checks.
- Frontend builds, packaging, installer tests, and installed-app smoke tests
  remain explicit release steps, not default agent checks.

## Verification

After implementation, run the new script from the repository root, inspect
the resulting Git diff, and confirm it does not include local data or build
outputs.
