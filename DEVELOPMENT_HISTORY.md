# JoeRoom Development History and Developer Handover

## Scope and baseline

This is the repository handover for JoeRoom's origin through the beta.2 release prepared on 20 July 2026. It combines the early shared ChatGPT development record with the later Codex development record. It replaces older handovers that describe the legacy balance-reset export or a pre-Electron version of the project.

The document records the agreed business workflow, technical design, safety decisions, release process, known defects, and future work. The early shared conversation contained prototypes, attempted fixes, and proposals as well as completed work; this document records a historical item as implemented only where it was subsequently confirmed by the conversation, repository history, or the beta.2 baseline. If the repository has later commits, review their diffs and update this document before treating them as part of this baseline.

Key baseline commits:

- e4b1ecd — billing-cycle reconciliation workflow.
- c8b7bd2 — UI, archiving, and application-data safety work.
- b899768 — packaged backend connection and shutdown correction.
- 1dac03c — backup and transfer-kit workflow.
- c79198e — frontend dependency compatibility cleanup.
- 6980e56 — inventory stock input focus fix.
- 4c42692 — employee directory navigation and database Git cleanup.

The installer prepared from this baseline was JoeRoom Setup 1.0.1-beta.2.exe.

Important earlier foundation commits, in order, are:

- 88ba8b8 - working local JoeRoom baseline.
- cb8b27a and 9c27ad2 - SQLite foundation and offline stabilization.
- 19bbd2a - first production-ready release.
- 012c8c9 - employee-selection/card UI overhaul.
- 4656c19 - popular menu-items endpoint and live FastAPI development backend.
- f943863 - menu item price-group dropdown.
- 7068512 - stabilization after the pre-Codex debugging period.

# 1. Project Overview

## Purpose of JoeRoom

JoeRoom is a local Windows desktop application for operating a Joe Room: a small workplace food-and-drink service run by the social club committee. It records employee purchases, manages menu items and stock, tracks balances, supports committee administration, and prepares a safe handoff into the existing Joe Bill Manager Excel workbook.

The original process was a physical Joe fridge/cabinet: colleagues took food or drink and the committee later transferred ticks into the billing workbook. The committee asked for a practical digital replacement for the purchase-recording part of that process. JoeRoom was therefore designed for a shared work-device environment, not as a consumer e-commerce product.

JoeRoom does not replace Joe Bill Manager. The Master workbook remains the authority for the final bill because it includes the committee's other financial activity, such as carried balances, payments, credits, subscriptions, and other charges. JoeRoom records the Joe Cabinet purchasing side of the process and reconciles official final totals back into its balance display.

## Target users

- Employees and civilian staff placing kiosk-style orders.
- Military staff whose official display names may contain suffixes such as AC, CPL, SGT, W/O, or F/S.
- Civilian staff whose names may not have a suffix.
- A committee, usually one trusted administrator, who manages people, stock, balances, billing, recovery, and releases.

The roster used during this work contained 39 people.

## Overall goals

- Make ordering quick on a shared kiosk or touch-friendly Windows device.
- Keep committee tasks understandable without specialist technical knowledge.
- Preserve the existing Joe Bill Manager macro workbook and workflow.
- Keep data safe across billing cycles, releases, restores, and computer moves.
- Avoid silently losing balances, orders, stock history, or billing documents.
- Keep source code, generated installers, and live data clearly separated.

## Business problem being solved

The legacy billing export marked waiting orders exported and reset every employee balance to zero. That was unsafe because Joe Bill Manager produces the official balances only after the committee transfers ticks, runs Print Bill Cycle, and includes payments, credits, subscriptions, and other charges.

JoeRoom now freezes the completed Joe Cabinet order set, generates a transfer sheet, continues accepting new orders for the next cycle, then imports the official Print BILLS totals. This removes the unsafe reset and preserves a history of each cycle.

# 2. Chronological Development Timeline

## Pre-Codex foundation: Emergent handoff to a local desktop app (18-19 July 2026)

### Project origin and local bootstrap

The initial application was generated in Emergent and then handed over as source code. The first objective was not a feature rewrite: it was to make the project run reliably on a local Windows computer, where the committee could eventually use an installed application without hosting a website.

The work established the local development toolchain: Node.js and npm for the frontend, Python 3.13 and a virtual environment for the backend, VS Code, and a repository rooted at `C:\Users\getam\Desktop\JoeRoom`. Early issues included npm dependency resolution, Python interpreter selection in VS Code, virtual-environment setup, and learning the difference between the frontend development server and the FastAPI backend.

Git was introduced early as the recovery mechanism for source code. The project added a README, deployment notes, a Git quick-start guide, and documentation folders before the larger operational changes began. This matters because the user was new to source control and needed a repeatable way to checkpoint work and recover from experimentation.

### MongoDB-to-SQLite migration

The Emergent version depended on MongoDB. Initial local running exposed the cost of that choice: connection configuration, environment variables, and an unnecessary external service for a small, offline workplace tool. The project deliberately migrated to a local `JoeRoom.db` SQLite database using SQLModel/SQLAlchemy.

The migration retained a collection-style access facade (`find`, `find_one`, `update_one`, and similar operations) over SQL tables. That was a pragmatic compatibility decision: it allowed the existing route logic to move away from MongoDB without a risky, simultaneous rewrite of every API endpoint. The result was an offline-first app with a single database file that can be backed up and moved between computers.

### First setup and API reliability work

The initial setup flow was made to work locally, but it exposed important development pitfalls. The frontend was at times configured for port 8001 while Uvicorn actually ran on port 8000; setup requests could reach the wrong service or appear to complete only after a browser refresh. Route-prefix confusion around `/api/setup` compounded the issue.

The fixes aligned the frontend backend URL, FastAPI route shape, and local startup process. This established the rule still used by the project: distinguish the React development server from the FastAPI API, and verify which process owns port 8000 before diagnosing an application feature.

### First Electron packaging and production release

The project then moved from a browser-oriented local app to a Windows desktop app. The backend was packaged with PyInstaller, the frontend was built for production, and Electron became the shell that starts the local backend and displays the application. The first packaging attempts produced a yellow/blank Electron window and confusing developer-tool behaviour; these were resolved by correcting Electron's startup and frontend loading sequence.

The root `npm run dev` workflow was also refined so development launches the intended Electron experience with the services it requires. The first NSIS installer followed. This established the release model used today: source/development work is separate from a packaged installer, and a production update requires rebuilding and testing the installer.

### Touch-first employee and ordering UI

The early UI work focused on the screens used most often on a shared Windows tablet or Surface-style device. Employee selection was rebuilt around cards, readable names, photos/avatars, balance visibility, and touch targets. Several iterations solved card-name clipping, hover/animation conflicts, card sizing, and narrow-screen layouts.

Operational rules were also clarified at this stage:

- Negative balances are valid and represent a credit/surplus; they must be displayed clearly rather than treated as an error.
- Blacklisting must prevent selection/ordering while still allowing committee review and removal.
- The employee directory must stay usable for people who are less comfortable with computers.
- Ordering is the highest-frequency task: select employee, choose a category/item, adjust quantity, and submit with minimal typing or scrolling.

The resulting visual direction - compact responsive cards, persistent balance context, obvious actions, and touch-friendly controls - is still the governing UI philosophy.

### Menu price groups, Quick Picks, and stabilization

The menu had roughly thirty items across categories and price groups. To make ordering faster, menu items were grouped by category and price, and a popular-items/Quick Picks capability was introduced using actual order history rather than a fixed list. The requested definition was activity since the relevant billing period, rather than an arbitrary last-thirty-days window.

Price-group work required a database/data migration and changes in both Menu Manager and Ordering Screen. During this period, stale backend processes, port conflicts, and differences between the packaged executable and source development run made changes appear not to take effect. An attempted price-group change became unstable enough that the user deliberately returned the source tree to a known Git checkpoint and requested a comprehensive stabilization audit.

The audit and follow-up fixes produced the stabilized `7068512` baseline. Price groups then worked correctly in the development flow. This incident directly shaped later practice: make focused changes, inspect `git status` before a rollback, verify the running backend and database, and avoid treating a packaged executable as proof that source changes have loaded.

### Transition into the current billing-cycle work

Once the local app, SQLite storage, packaging, core employee flow, and price groups were stable, the committee's Master workbook was supplied for analysis. It was explicitly noted to contain macros and links. The next workstream was to integrate JoeRoom safely with Joe Bill Manager without altering the workbook - the billing-cycle redesign documented below.

## Billing-cycle redesign

### What was built

The destructive export was replaced by a frozen billing-cycle workflow:

1. Freeze all waiting orders into a named cycle.
2. Generate a separate tick-transfer workbook.
3. Store the generated workbook inside the cycle record.
4. Mark only frozen orders exported.
5. Continue accepting new purchases for the next cycle.
6. Upload the saved Joe Bill Manager workbook after Print Bill Cycle.
7. Preview and validate the imported final totals.
8. Apply official totals plus all purchases made after the freeze.
9. Store the returned final-bills workbook inside the cycle record.

### Why it was built

The committee must keep selling food and drinks while a previous period is processed in the Master workbook. Export is a financial boundary, not a reason to reset a balance.

### Problems and decisions

- The original example named a five-dollar Tim Tams item. This was clarified: any item may be five dollars.
- JoeRoom must not modify the Master workbook's macros or layout.
- The committee needed a one-paste transfer rather than manual employee-by-employee work.

The resulting rules are:

- Values from $0.50 to $4.50 map to their matching tick columns.
- Every $5.00 item maps to two $2.50 ticks.
- Unsupported prices block freezing instead of generating incorrect data.
- The JoeRoom transfer is a new workbook; the Master workbook is not modified.
- Every active employee appears alphabetically in the tick table, including zero-tick rows.
- Only one unresolved frozen cycle is allowed at a time.

## Master roster import and name matching

Employee Management gained Master workbook import preview/import. It creates active employee records from the official roster and preserves full supplied display names.

This was needed when the first Print BILLS import reported unknown names because JoeRoom did not yet contain the Master roster. The committee imported 39 people.

Problems encountered:

- A header TOTAL row was read as an invalid money row.
- Military rank suffixes made short app names differ from Master names.
- Jason appeared missing because the application record did not initially match Roh, Jason, AC.

Solutions:

- Import the roster before final-bill reconciliation.
- Preserve full Master display names, including rank suffixes.
- Ignore header-like rows and validate every TOTAL.
- Block imports with unknown names, duplicate names, ambiguous names, frozen-cycle names missing from Print BILLS, or invalid totals.
- Prefer the name snapshot saved at freeze time so a later roster rename does not automatically break a valid returned workbook.

## Billing instructions and test workflow

The billing screen was given short instructions explaining:

- Transfer copy: the frozen tick-transfer workbook created by JoeRoom.
- Final bills copy: the completed Joe Bill Manager workbook that supplied official totals.

The user also tested controlled cycle resets. These were testing aids, not the intended production model. Production safety comes from immutable cycle snapshots and data backups.

## UI, archive, and committee workflow improvements

The user needed the app to remain practical with 39 employees. Improvements included:

- Retaining the useful balance display on employee cards.
- Recently used employee cards.
- Employee search and stronger alphabetical navigation.
- Roster-oriented employee management and clearer status filters.
- Archive rather than permanent deletion for employees and menu items.
- Improved Menu Manager visibility with status filtering, categories, and price groups.
- In-app explanations for billing-history files.
- Easier inventory adjustment controls.

The design objective is task-first committee work: find people, stock, billing actions, and recovery options quickly.

## Blacklisting and balance administration

JoeRoom supports warning thresholds, automatic blacklisting after a threshold/time period, manual committee blacklisting, manual removal after payment, and practical balance adjustment controls.

The user reported that one-cent balance increments were too small for real administration, so the balance controls were made more practical.

The key decision is that automatic and committee-imposed blacklisting are separate. A committee blacklist remains in force until the committee removes it.

## Installed app, development app, and backend shutdown

The installed and development applications intentionally use different databases:

~~~~text
Installed app:    LocalAppData\JoeRoom\database\JoeRoom.db
Development app:  backend\database\JoeRoom.db
~~~~

This prevents experimental work from changing live committee data.

Electron shutdown was corrected after JoeRoomBackend.exe could remain running after the window closed. Electron now waits for Windows process-tree termination. This prevents hidden backend processes from locking the SQLite database and blocking copies, restores, or deletion.

## Backup, restore, transfer kit, and database Git cleanup

Settings gained in-app backup, transfer-kit, and restore controls. Restore requires typing RESTORE and creates a pre-restore safety copy before replacing active data.

The PowerShell transfer-kit helper packages the newest installer, a safe application-created data backup, a README, and optionally the Joe Bill Manager workbook for a computer move.

The development database was removed from Git tracking and added to .gitignore. It remains on disk and works locally, but normal test activity cannot accidentally become a source-control change.

## Dependency compatibility cleanup

The frontend had npm ci peer-dependency conflicts. The conservative compatible set is:

- React and React DOM 18.3.1.
- date-fns 3.6.0.
- ESLint and @eslint/js 8.57.1.

This preserves react-day-picker v8, which existing code uses, and fits Create React App. A clean npm ci and frontend production build passed without legacy-peer-deps.

Create React App remains usable but old. Replacing it with Vite is a separate future maintenance task.

## Beta.2 usability fixes

Two user-reported issues were completed:

1. Inventory stock adjustment fields no longer lose focus after the first digit.
2. Employee selection gained surname-initial grouping and Jump to controls while retaining search, recent employees, balance cards, and blacklist behaviour.

The stock field bug was caused by defining stock row/card components inside Inventory. Every state change recreated the component type and remounted the controlled input. The implementation now returns stable element trees, so values such as 35 can be typed continuously.

# 3. Architecture

## Frontend

The frontend is a React application under frontend/.

Primary technology:

- React 18.3.1 and React DOM 18.3.1.
- Create React App with CRACO.
- HashRouter for desktop-safe routing.
- Axios for local HTTP requests.
- Tailwind CSS and reusable UI components.
- Sonner toast messages.
- Lucide icons.

App.js checks setup status and routes between employee and committee pages. SessionContext holds current employee/order session state. EmployeeCard is the reusable employee-selection component and intentionally displays balance status.

The frontend defaults to http://127.0.0.1:8000 for its backend. This is deliberate: packaged builds must work without an untracked frontend environment file.

Important frontend files:

- frontend/src/App.js — routes and setup gate.
- frontend/src/contexts/SessionContext.js — active employee/order state.
- frontend/src/pages/EmployeeSelect.js — search, recents, grouped directory, warnings.
- frontend/src/components/ui/EmployeeCard.jsx — card and balance display.
- frontend/src/pages/OrderingScreen.js and OrderConfirmation.js — ordering flow.
- frontend/src/pages/EmployeeManagement.js — roster administration.
- frontend/src/pages/MenuManager.js — menu administration.
- frontend/src/pages/Inventory.js — stock adjustment and shopping list.
- frontend/src/pages/BillingExport.js — billing cycle freeze, preview, reconcile.
- frontend/src/pages/Settings.js — settings and data recovery.

## Backend

The backend is FastAPI in backend/server.py, served locally by Uvicorn on 127.0.0.1:8000.

The API router is prefixed with /api. The backend owns all business rules: balances, blacklisting, inventory writes, order validation, billing freeze/reconciliation, workbook creation/parsing, backup validation, and restore safety.

Important backend files:

- backend/server.py — API routes and business logic.
- backend/database.py — SQLite paths, SQLModel models, schema compatibility, collection façade.
- backend/run_server.py — Uvicorn entry point.
- backend/JoeRoomBackend.spec — PyInstaller definition.
- backend/tests/test_billing_cycles.py — focused billing-cycle tests.

## Database

JoeRoom uses SQLite through SQLModel and SQLAlchemy.

This was an intentional migration from the MongoDB-backed Emergent handoff. SQLite removed the need for a separately running database server and made the small, local deployment practical. The collection-style access facade in `database.py` is historical compatibility infrastructure from that migration; it lets much of the older route code use document-like operations while the persisted data is relational SQLite.

database.py contains:

- SQLite path selection.
- SQLModel tables.
- compatibility updates for older local databases.
- a collection-style façade supporting find, find_one, update_one, update_many, and to_list.

Core models:

- settings — committee PIN, setup state, settings, thresholds, billing metadata.
- employees — names, service number, balance, active/archive state, blacklist state, photo.
- menu_items — category, price group, price, stock, reorder level, active/archive state.
- orders — employee, date, line items, total, exported state.
- inventory_history — stock changes, action, reason, date.
- export_history — legacy reporting/export metadata.
- billing_cycles — frozen snapshots, transfer workbook, final-bills workbook, totals, status.

The source database is live test data and must not be committed. The packaged database is live committee data and must not be edited or copied while the backend still holds it open.

## Electron

electron/main.js manages the desktop lifecycle.

At launch it:

1. Checks that the local backend port is free.
2. Starts JoeRoomBackend.exe in packaged mode or Python/Uvicorn in development.
3. Waits for the backend to respond.
4. Loads the frontend build in packaged mode or the development server in dev mode.

At shutdown it terminates the backend process tree. On Windows this is synchronous so Electron cannot exit before the backend has stopped.

The root package configuration builds a Windows NSIS installer. It includes the backend executable and frontend build, but deliberately excludes JoeRoom.db.

## APIs and communication

~~~~text
Employee or committee action
        ↓
React page and local state
        ↓ Axios over localhost
FastAPI route in backend/server.py
        ↓
Validation and business rule
        ↓
SQLite collection façade and SQLModel
        ↓
JoeRoom.db
        ↓
JSON response, spreadsheet download, or blocking validation error
        ↓
Updated screen, toast, preview, or confirmation
~~~~

Major API groups:

- Setup/settings and committee login.
- Employees, roster import, archive, and blacklist.
- Menu items and orders.
- Inventory, history, low stock, shopping list, and exports.
- Sales and inventory reports.
- Billing cycles, transfer download, final-bill preview/reconcile, snapshots.
- Backup, transfer kit, and restore.

## Folder structure

~~~~text
JoeRoom/
├── backend/
│   ├── database.py
│   ├── server.py
│   ├── run_server.py
│   ├── requirements.txt
│   ├── requirements-dev.txt
│   ├── JoeRoomBackend.spec
│   └── tests/
├── electron/
│   └── main.js
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── contexts/
│   │   ├── pages/
│   │   └── App.js
│   ├── package.json
│   └── craco.config.js
├── scripts/
│   └── create-transfer-kit.ps1
├── docs/
├── package.json
└── DEVELOPMENT_HISTORY.md
~~~~

# 4. Features Implemented

## Setup and committee administration

JoeRoom provides initial setup, a committee PIN, a committee dashboard, configurable warning/blacklist thresholds, and administration for employees, menu, stock, orders, reports, billing, and data recovery.

The current operating model assumes one committee administrator. Individual accounts, role separation, and password hashing were discussed but are not required for this model.

## Employee selection and ordering

Employee selection supports:

- Search by display, first, or last name.
- Recently used cards stored locally in the browser.
- Alphabetical directory grouped by surname/display-name initial.
- Jump to initial controls.
- Balance status and balance amount.
- Balance warning before ordering when configured.
- Suspension instead of ordering for blacklisted people.

Relevant files include EmployeeSelect.js, EmployeeCard.jsx, OrderingScreen.js, OrderConfirmation.js, and SessionContext.js.

## Employee management

Committee users can create, edit, import, search, filter, archive, and restore employees. Records include names, optional service number, balance, photo, active state, and blacklist state.

Master import preserves display names. This matters because Print BILLS matches by name and military suffixes are operationally significant.

Employee removal archives the record by setting it inactive rather than permanently deleting history.

## Balances, warnings, and blacklisting

Default baseline thresholds:

- Warning: balance over $40 for 14 days.
- Automatic blacklist: balance over $100 for 28 days.

Committee users can manually blacklist or remove a blacklist. A manual blacklist is independent from automatic calculation.

## Menu and stock management

Menu items support name, category, price group, price, stock, reorder level, availability, and archive state.

Inventory supports:

- Positive and negative adjustments.
- Plus/minus controls.
- Optional reason/note.
- Saved inventory history.
- Low-stock detection.
- Shopping list generation, printing, and spreadsheet export.

The stock input accepts multi-digit signed values without losing focus.

## Orders and reports

Orders capture employee, date, line items, price at time of sale, total, and billing export state. Committee users can manage eligible orders and use sales/inventory reports.

Historical order data is retained so reports and billing remain meaningful after a related employee or item is archived.

## Billing cycles

### Freeze and transfer

Freezing:

- Selects all waiting, unexported orders.
- Generates Tick Transfer and Cycle Snapshot sheets.
- Includes every active person alphabetically, including zero-tick rows.
- Maps $0.50–$4.50 values directly.
- Converts each $5.00 item to two $2.50 ticks.
- Stores the transfer workbook in the cycle.
- Marks the included orders exported.
- Does not reset balances.

It blocks unsupported prices, duplicate employee names, unknown ordered employees, and a second unresolved frozen cycle.

### Final-bill import and reconciliation

JoeRoom reads the Print BILLS sheet from a saved Joe Bill Manager workbook and previews:

- Unknown spreadsheet names.
- Duplicate names in the spreadsheet.
- Ambiguous JoeRoom employee names.
- Frozen-cycle names missing from Print BILLS.
- Invalid TOTAL values.

Only a clean preview can be applied.

~~~~text
New JoeRoom balance
  = official Print BILLS TOTAL
  + purchases created after cycle freeze
~~~~

Negative totals are valid credits/surplus and must not be clamped to zero. The uploaded final-bills workbook and resulting totals remain stored with the billing cycle.

## Backup, restore, and transfer kit

Settings supports backup download, transfer kit download, and restore from backup ZIP/database file.

Restore requires typing RESTORE. It validates data, creates a pre-restore safety copy, and writes the replacement safely. Restart JoeRoom after restore.

The transfer kit helper packages:

- The newest production installer.
- A safe backup from the running installed app.
- A README.
- The optional Joe Bill Manager workbook.

Example command:

~~~~powershell
.\scripts\create-transfer-kit.ps1 -MasterWorkbookPath "C:\Users\getam\Desktop\Copy of Joe Bill Manager v1.0(2023).xlsm"
~~~~

The installed app must be open because the script requests a consistent backup through the local API.

## Installer and beta workflow

The root package process builds the PyInstaller backend, React production bundle, and Windows NSIS installer. The installer does not include live data, so updating the app preserves the LocalAppData database.

# 5. Major Technical Decisions

## Electron desktop shell

Electron provides an ordinary Windows installer and a kiosk-friendly desktop shell while retaining a React frontend and local Python backend. Committee users do not need to run a server manually.

## MongoDB-to-SQLite local storage

The original handoff used MongoDB. SQLite replaced it early because JoeRoom is a small, local, offline-first application:

- No database server or cloud credentials.
- A portable data file.
- Practical backup/restore and PC transfer.
- Normal operation without network access.

The backend uses a Mongo-like collection facade over SQLite so existing collection-style route code can continue. Do not add a Mongo service merely because code resembles document-store access.

## Joe Bill Manager remains the financial authority

The Master workbook owns official billing calculations and macros. JoeRoom transfers ticks into that process and imports official totals around it. Direct Master automation was intentionally avoided because it risks macro/layout damage and would duplicate financial rules.

## Immutable cycle snapshots

Each billing cycle retains employee/order snapshots, generated transfer workbook, returned final-bills workbook, final totals, timing, and status. This is safer than recalculating old cycles from mutable current data or overwriting an old export.

## Source and production data separation

Development and production must not silently share the same live database. Test realistic workflows with a restored development copy; conduct real orders and billing in the installed app.

## Git is not a data backup

Source, package locks, tests, and documentation belong in Git. Databases, credentials, backups, transfer workbooks with real data, and generated installers do not.

## UI philosophy

JoeRoom is for non-technical operational users:

- Search before scrolling.
- Show recent people first.
- Keep useful balance information visible.
- Archive rather than delete.
- Explain high-risk workflows where they occur.
- Use preview and confirmation before restore/reconcile.

The same principle applies to shared-device usability: prefer direct controls, practical wording, readable names, and visible current context over dense administration screens or hidden gestures. Employee Selection and Ordering Screen deserve more interaction testing than rarely used report pages because they carry the everyday workflow.

## Manual files before automation

The supported billing workflow starts with manual download/upload. It is transparent and retains the committee's existing email process. Do not add email automation without a separate design for credentials, permissions, delivery failure, and a manual fallback.

# 6. Bugs and Challenges

## Initial local setup and API mismatch

Cause: frontend environment configuration, Uvicorn's actual port, and `/api` route expectations were not aligned after the Emergent handoff. Setup could appear to succeed only after a refresh or send requests to the wrong local service.

Solution: align the frontend API URL with the FastAPI server, correct setup-route handling, and document the separate roles of the React server and the API backend.

Lesson: an Electron/React/FastAPI app can have several local processes. Check the running URL, port owner, and current backend before assuming a route or UI change is defective.

## First Electron yellow/blank window

Cause: the early Electron shell did not yet have a reliable startup/loading sequence for the packaged backend and frontend assets.

Solution: correct Electron main-process startup, wait for the local backend, and distinguish development-server loading from packaged frontend loading.

Lesson: package and test the whole application, not just the frontend or backend in isolation. A successful React page in a browser is not proof that the installed desktop app will start correctly.

## Stale backend and price-group debugging incident

Cause: source runs, packaged runs, and manually started Uvicorn processes could target different code, ports, or database files. A multi-step price-group migration was then hard to validate and left the tree unstable.

Solution: identify and stop the conflicting process, use the intended root development workflow, return deliberately to a known Git checkpoint when the experiment became unsafe, and complete a focused stabilization audit.

Lesson: do not accumulate speculative patches around an uncertain runtime. Establish which executable, backend, port, and database are live; then make one small, verifiable change.

## Unsafe export reset

Cause: export was treated as a period end before official totals existed.

Solution: frozen cycle, permanent snapshots, final-bill preview, and official total plus post-freeze purchase reconciliation.

Lesson: financial export must preserve history rather than erase balances.

## Print BILLS import failures

Cause: incomplete roster, rank-bearing name differences, and header rows.

Solution: Master roster import, display-name preservation, normalised matching, frozen-name snapshots, header filtering, and blocking preview errors.

Lesson: financial imports must preview and explain mismatches. Never guess or partially apply.

## Method Not Allowed during testing

Cause: an old locally running backend had not loaded the newly added route.

Solution: close and restart JoeRoom so FastAPI starts the current code.

Lesson: the desktop window and backend are separate processes. Check port 8000 ownership before diagnosing a route.

## Backend remained after close

Cause: asynchronous Windows cleanup could end with Electron, leaving the backend alive and SQLite locked.

Solution: synchronous Windows process-tree termination in Electron.

Lesson: lifecycle control is data-integrity work.

## Installed app used unexpected data

Cause: packaged/source database paths were not originally separated clearly enough.

Solution: packaged mode uses LocalAppData; source mode uses backend/database.

Lesson: installer resources and mutable user data must not share a location.

## Development database in Git status

Cause: backend/database/JoeRoom.db was tracked.

Solution: add it to .gitignore and remove it from Git's index without deleting the physical file.

Lesson: ignoring an already-tracked file is not enough.

## npm ci conflict

Cause: React 19, react-day-picker v8, date-fns, ESLint 9, and Create React App had incompatible peer expectations.

Solution: align React 18, date-fns 3, and ESLint 8, then regenerate the lockfile.

Lesson: do not use npm audit fix --force as a shortcut for peer-dependency problems.

## Inventory input focus loss

Cause: nested component types were recreated on each Inventory render.

Solution: use stable rendered element trees.

Lesson: test typing 35, -30, Backspace, increment/decrement, and Save, not only builds.

## Accidental deletion concern

Cause: committee administrators need recovery from routine mistakes.

Solution: archive employees/menu items rather than permanently delete history.

Lesson: operational applications should prefer reversible state changes.

# 7. Current Project State

## Working at the beta.2 conversation baseline

- Frontend production build passed.
- PyInstaller backend build passed.
- Electron NSIS installer build passed.
- The installer was checked to exclude JoeRoom.db.
- The installed app uses AppData data.
- The development app uses a separate project database.
- The backend closes when Electron closes.
- Billing freeze, tick transfer, preview, reconcile, and cycle snapshots exist.
- Master roster import loaded 39 people.
- Employee selection supports search, recents, balance cards, initials, and Jump to.
- Inventory supports multi-digit signed adjustment.
- Archive behaviour protects employee/menu history.
- In-app backup/restore and PC transfer exist.
- Beta.2 source changes were committed and pushed.

## Beta release status

The beta.2 installer was prepared at:

~~~~text
dist\JoeRoom Setup 1.0.1-beta.2.exe
~~~~

Before a beta update, make an in-app backup. After installation, smoke-test employee count, billing history, employee selection, inventory adjustment, Settings backup, and clean shutdown.

## Incomplete or deferred

- No individual committee accounts, roles, or hashed credentials are required for the single-administrator model.
- No conversation-approved email automation for billing.
- No scheduled automatic backup process.
- No complete audit log for every committee action.
- No formal schema-version ledger beyond in-code compatibility migrations.
- Create React App has not been replaced with Vite.
- Roster, billing-centre, and menu usability improvements remain iterative.

# 8. Future Roadmap

## Usability

1. Continue roster improvements: clearer active/archive/blacklist filters, restore workflow, bulk actions, and import preview refinements.
2. Consolidate billing into a single Billing Centre: waiting orders, freeze, transfer, final-bill preview/apply, history, snapshots, and next action.
3. Continue Menu Manager navigation: category/price filters, compact item browsing, archive/restore, and clearer low-stock cues.

## Reliability and governance

4. Create automatic safety backups before reconciliation, bulk roster changes, archive/restore, and data restore.
5. Add an audit trail for balance changes, blacklisting, archived/restored records, and billing actions.
6. Add explicit schema versions and tested database migrations.
7. Add a diagnostics screen showing app version, database location, latest backup, and backend health.

## Security and maintenance

If more than one administrator becomes necessary, design individual accounts, salted password hashes, roles, audit controls, and recovery authority as a dedicated project.

Replace Create React App/CRACO with Vite only in a dedicated maintenance release, not alongside financial workflow changes. Keep installer versions and source commits aligned.

# 9. Development Philosophy

## Safety before convenience

JoeRoom holds money-adjacent operational records. Prefer:

- Preview before import.
- Archive before delete.
- Snapshot before mutation.
- Confirmation before reconcile/restore.
- Backup before release or migration.
- Clear blocking errors instead of hidden guesses.

## Keep Joe Bill Manager intact

Do not modify the Master workbook's macros, layout, or calculation columns unless a separate tested project explicitly authorises it. JoeRoom should generate transfer data and import final totals around it.

## Source code versus live data

Source, package locks, tests, and documentation belong in Git. Live databases, backups, transfer workbooks with real data, credentials, and installers do not.

Before touching data:

1. Confirm whether the installed or development app is running.
2. Confirm the database location.
3. Make a safe backup.
4. Confirm JoeRoomBackend.exe has stopped before copying/replacing a database.

## Coding conventions

- Frontend: React functional components, hooks, Axios, Tailwind utilities, Sonner feedback.
- Backend: FastAPI routes, Pydantic models, explicit HTTP errors, local SQLite access.
- Preserve defaults that let packaged apps work without developer-only configuration.
- Comment non-obvious financial rules, schema migration, and process lifecycle behaviour.
- Avoid nested React component types around controlled inputs if they can remount.
- Preserve unrelated working-tree changes.

## Testing approach

Test according to risk:

- Billing work: focused backend tests and manual freeze, preview, reconcile with representative workbook copies.
- Frontend work: production build and real interaction tests.
- Packaging: build, install over known data, confirm no bundled database, confirm shutdown.
- Backup/restore: use copied/disposable data and verify safety copies.

Useful commands:

~~~~powershell
npm ci
cd frontend
npm ci
npm run build
cd ..

py -3.13 -m venv backend\venv
backend\venv\Scripts\python.exe -m pip install -r backend\requirements.txt

cd backend
venv\Scripts\python.exe -m pytest tests\test_billing_cycles.py -q
cd ..

npm run dev
npm run dist
~~~~

## Commit and release philosophy

- Keep commits focused on one outcome.
- Review git status and git diff --check before commit.
- Never stage a database, backup, transfer workbook, build output, or credential file unintentionally.
- Push only after explicit approval.
- Give every beta installer a unique version.
- A beta is not finished until installed-app smoke tests pass.

# 10. Important Context

## Employee name rules

Employee display names should align with Joe Bill Manager:

- Military names may have suffixes such as AC, CPL, SGT, W/O, or F/S.
- Civilian names may not have a suffix.
- Service number is optional but is the preferred stable identifier when available.
- Do not casually shorten/reorder official display names after cycles exist.
- Duplicate normalised display names block a freeze because Print BILLS imports by name.

## Tick and price rules

For the Joe Bill Manager transfer:

- $0.50, $1.00, $1.50, $2.00, $2.50, $3.00, $3.50, $4.00, and $4.50 map directly.
- Every $5.00 item becomes two $2.50 ticks.
- Item name does not change the five-dollar rule.
- Unsupported prices must be corrected before freeze.

## Official billing workflow

~~~~text
JoeRoom records purchases
        ↓
Committee freezes waiting orders and downloads Tick Transfer
        ↓
Committee pastes tick columns into Joe Bill Manager
        ↓
Committee runs existing Print Bill Cycle
        ↓
Committee sends the normal single bills spreadsheet
        ↓
Committee saves the completed Master workbook
        ↓
JoeRoom previews Print BILLS totals and applies a clean import
        ↓
JoeRoom retains later purchases for the next cycle
~~~~

Do not reset balances after freeze. Do not alter a frozen transfer with a new purchase. Do not apply a file with unresolved preview errors.

## Balance after final import

The Master workbook's final TOTAL is authoritative and can be positive or negative.

~~~~text
New JoeRoom balance
  = official final TOTAL
  + purchases made after frozen export
~~~~

Example: a person with $5 credit in Print BILLS who buys $12 after freeze should show $7 owing provisionally until the next official import.

## Stock workflow

1. Enter a positive number to add stock or a negative number to correct/remove stock.
2. Use plus/minus controls if preferred.
3. Add a reason if useful.
4. Save.
5. Use low-stock/shopping-list views for replenishment.

## Blacklist workflow after payment

1. Update the employee balance.
2. Confirm automatic warning/blacklist conditions have cleared.
3. Remove a committee-imposed blacklist when appropriate.
4. Confirm the employee can select their card again.

## Moving to another computer

1. Create an in-app backup or transfer kit from the live installed app.
2. Install JoeRoom on the destination computer and open it once.
3. Restore through Settings > Data Backup & PC Transfer.
4. Verify employee count, balances, and billing history.
5. Keep the old device/data unchanged until verification succeeds.

The transfer kit moves production app/data. Development continuity still requires a repository clone/pull plus Node LTS, Python, and an editor on the new machine.

## Operating model

The Joe Room is a social-club workplace food/drink service. Staff select their name and record purchases on a shared Windows device; the committee later manages stock, balances, bill transfer, and recovery. The current model assumes one trusted committee administrator and intentionally favours a simple committee PIN and clear screens. If administration becomes shared, revisit credential storage, roles, audit history, and recovery authority before delegating access.
