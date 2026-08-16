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

## Development record

- Update `DEVELOPMENT_HISTORY.md` for significant completed implementations or functional updates: changes to user workflows, billing or data rules, database structure, safety boundaries, deployment, or architecture.
- Skip minor housekeeping such as small wording, formatting, or routine internal cleanup that does not affect how JoeRoom works or is maintained.
- Record the purpose, affected area, data or workflow safety impact, and the verification that actually ran.
- Do not describe proposals, investigations, or unverified work as completed implementation.

## In-app update notes

- When a completed update, improvement, or bug fix in a future release is appropriate for users to know about, add a clear, accurate staff-facing summary to the `unreleased` section of the `Joe Room Update — Unreleased` structured block in `DEVELOPMENT_HISTORY.md`. Changes to how staff or committee users see, use, or interact with JoeRoom are a common example, not the only case.
- Before releasing, run `npm run finalize:release-notes -- <version> <YYYY-MM-DD>`. This moves the draft into the dated release archive and regenerates `frontend/src/data/joeRoomUpdates.js`; do not edit that generated file directly. `npm version` refuses to proceed unless the latest finalized notes match the version being released and no staff-facing drafts remain.
- Include meaningful new features, usability improvements, and user-experienced bug fixes. Exclude internal testing, refactoring, debugging, and invisible maintenance work from the staff-facing notes.
- Keep the in-app notes concise: group related work into no more than five visible notes per release, use one outcome-focused sentence per note, and keep each note under 160 characters. Prefer one major entry with up to three short bullets for a larger release; leave implementation detail in `DEVELOPMENT_HISTORY.md` outside the staff-facing block.
- Before a release, ensure the notes describe the actual completed changes and that the version shown by the generated in-app `What's new` dialog matches the version being released.

## Model and subagent routing

- For JoeRoom work, use the registered planner agent (`gpt-5.6-sol` with max effort) only for planning, architecture, orchestration, and task decomposition when the task is difficult enough to require it. The planner must not edit files or implement changes.
- Use the registered Luna agents (`gpt-5.6-luna` with max effort) for all other work, including investigation, implementation, tests, documentation, and final review. Do not route implementation or review work to Sol or Terra.
- These routing rules depend on the local Codex agent profiles being registered as `planner`, `worker`, and `explorer`; another PC must configure those profiles separately because they are not stored in the repository.
- Parallelize only independent read-only investigation or isolated worktrees. Never let concurrent writers touch the same files or a live database.

## Code-mode tool concurrency

- In Code Mode, when functions.exec is available, batch independent tool calls within a bounded stage into one functions.exec invocation.
- Prefer await Promise.allSettled([...]) for independent inspections, diagnostics, and verification where partial results remain useful. Inspect every result.
- Use await Promise.all([...]) only when every call must succeed for the stage to proceed and any later results are not needed if one fails. It does not cancel already-started calls.
- Keep dependencies, waits/resumes, approvals, conflicting mutations, shared-output builds, live mutations, patches, and investigations driven by earlier results sequential.
- Do not split otherwise independent, batchable inspections across separate outer tool calls.
