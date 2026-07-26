# Beer Shout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add safe, shared time-limited Beer Shouts without changing recipient billing, stock accuracy, or Tick Transfer layout.

**Architecture:** Persist a BeerShout, immutable BeerShoutUse ledger, and one finalized settlement per shout. Ordinary orders retain recipient and stock history; shout settlements are exported separately and manually charged in Master.

**Tech Stack:** FastAPI, SQLModel/SQLite, React, openpyxl, pytest.

## Global Constraints

- Alcoholic eligibility is the existing exact `Drinks (Alcoholic)` menu category.
- Every shout use reduces stock exactly once and recipient charge is zero.
- Tick Transfer layout remains unchanged; Beer Shouts is the first workbook sheet.
- Billing cycles snapshot/export shout settlements once only.
- Never use the installed production database while testing.

---

### Task 1: Persistence and migrations

**Files:** `backend/database.py`, `backend/tests/test_qol_updates.py`.

- [ ] Add `BeerShoutDB`, `BeerShoutUseDB`, and immutable settlement fields; add explicit additive migrations/backfills for existing databases.
- [ ] Write failing tests proving old databases gain the new tables/empty fields without changing normal orders.
- [ ] Implement minimal migration, run the focused tests, and commit.

### Task 2: Atomic backend shout lifecycle and checkout

**Files:** `backend/server.py`, `backend/tests/test_qol_updates.py`.

- [ ] Write failing tests for start, list-active, early-end, expiry, explicit selected shout, insufficient funds, duplicate checkout, one stock decrement, recipient zero charge, and shouter single settlement charge.
- [ ] Add transactional lifecycle/order handling and endpoints; preserve normal order behavior.
- [ ] Run focused suite and commit.

### Task 3: Billing freeze and Beer Shouts workbook sheet

**Files:** `backend/server.py`, `backend/database.py`, `backend/tests/test_billing_cycles.py`.

- [ ] Write failing tests for sheet order, exact four Beer Shouts columns, one export only, active shout excluded from freeze, post-freeze settlement counted next cycle, and unchanged Tick Transfer ticks.
- [ ] Implement immutable settlement snapshots, freeze assignment, reconciliation amounts, and first-sheet workbook output.
- [ ] Run billing tests and commit.

### Task 4: Employee-facing React flow

**Files:** `frontend/src/pages/OrderingScreen.js`, `frontend/src/pages/EmployeeSelect.js`, new focused components/tests as needed.

- [ ] Write failing tests for start/confirm/end shout controls, active-shout notification/how-to card, and Use a shout versus Buy normally prompt.
- [ ] Implement compact Surface-first UI and explicit shout chooser for alcoholic drinks.
- [ ] Run focused frontend tests and production build; commit.

### Task 5: Full safety verification and documentation

**Files:** `DEVELOPMENT_HISTORY.md`, relevant backend/frontend tests.

- [ ] Run `scripts/verify-safe.ps1`, Beer Shout billing tests, focused frontend tests, and frontend production build.
- [ ] Manually test two overlapping shouts, normal purchase, expiry, early end, billing workbook, and Surface-sized UI using non-production data.
- [ ] Record only checks actually run in development history and commit.
