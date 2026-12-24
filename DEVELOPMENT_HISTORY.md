# JoeRoom Development History and Developer Handover

## Scope and baseline

This document is the current developer handover for JoeRoom. It consolidates the inherited beta.2 project baseline with the confirmed work completed through the `1.0.1-beta.3` build. It deliberately records implementation decisions, verified behaviour, and known limits rather than chat speculation.

JoeRoom is a local-first Windows application. It is not a fully offline product: purchasing, stock, balances, billing, and backups run locally, while Gmail alerts and software updates require internet access.

The most recent installer built during this handover is:

```text
dist\JoeRoom Setup 1.0.1-beta.3.exe
```

Before making a release from a later working tree, check Git status and commit any intended source and documentation changes. Do not commit databases, backups, OAuth files, tokens, generated installers, or real billing workbooks.

## Billing cycle freeze check — 23 December 2026

- Billing Cycles now explains common blockers before staff try to freeze.
- Failed freezes carry a clear reason, while the read-only check leaves saved workbooks, exports, and balances unchanged.
- No automatic retry runs. Download headers protect the saved workbook response from unsafe text.
- Verification passed with 15 frontend tests in two focused billing suites, including existing local tests, and the production frontend build compiled. The main safe backend verification passed with 69 tests and 3 existing deprecation warnings.

## Billing, identity, transfer, checkout, and seasonal safety — 24 December 2026

- **Purpose** — Complete the confirmed billing recovery, roster, card correction, transfer, checkout, Merch, and Easter settings workflows without changing the database schema or sign-in flow.
- **Billing and identity safety** — Strict order/rank/Unicode-aware name matching blocks unknown, duplicate, ambiguous, and missing matches. Locked, rollback-safe `Print BILLS` import preserves new purchases made after freeze. Zero-dollar totals remain zero-tick audit lines, and every `$5.00` item maps by price to two `$2.50` ticks.
- **Synthetic recovery** — A synthetic `$0` line plus 50c and `$5` order was tested. Previously the test order returned HTTP 422. After the fix the `$5.50` workbook downloaded and the saved copy matched, with 1 x 50c tick and 2 x `$2.50` ticks.
- **Transfer and checkout safety** — Only a transfer between cards in the same ongoing Pie Day is blocked when the destination already has a cancelled order. Transfers preserve saved original prices, move open orders and balances once, and keep merged source cards read-only. Duplicate checkout prevention and rollback-safe Merch failures protect stock and balances.
- **Committee and seasonal UI** — Waiting Merch, Pie Day, and Beer Shout work appears on Committee Home without normal orders. The Surface Go holiday shell preserves existing holiday designs, keeps decorations outside controls, scrolls on small screens, and Auto Easter covers Good Friday through Easter Monday.
- **Electron verification** — Final synthetic Electron result was `completed: true` after 20 ordering checks covering Standard and all four holiday themes. Scroll and checkout hit tests passed at actual rendered viewports 962×542, 1026×642, 1282×802, and 802×830. Lower committee actions passed at all four sizes. Archived-card deletion and same-person transfer passed on the 1026-wide case. Under 1280 px Categories opens a drawer to avoid overlap, while short screens scroll the toolbar with the catalog and keep checkout accessible. No physical Surface Go or installed data was accessed.
- **Verification** — `scripts/verify-safe.ps1` passed 91 tests. Isolated `backend/tests/test_new_workflows.py` passed 17 tests, for 108 backend tests total. The 23 tracked/added Jest suites passed 108 tests. Electron/release Node tests passed 18 tests and the production build passed. Two separate preexisting untracked checks, `Inventory.test.js` missing required physical count input and `SearchableSelect.test.js` Radix teardown, were excluded from these counts.

## Pie Day chooser and saved-menu draft workflow — 2 December 2026

- **Purpose:** Make the pre-start Pie Day path begin with one clear saved-bakery choice, then separate starting the event from reviewing the reusable menu.
- **Affected area:** Not-started administration now offers touch-friendly Start Pie Day and Edit/View Menu actions after selection. Saved-menu add, edit, archive, and removal changes stay local until the page-level Save menu action; starting uses the selected bakery and then returns to the active event menu.
- **Workflow safety:** Saved-menu persistence uses a menu-only bakery update so contact details are not overwritten. A not-started draft event ID never routes saved-menu edits through event menu endpoints, and dirty drafts block starting, switching bakeries, refreshing, or leaving until saved. Active, final-review, and finalized next-event lifecycle rules remain unchanged.
- **Verification:** Focused `PieDayAdmin` tests passed (15 tests); the production frontend build compiled successfully; and the safe temporary-database backend verification passed (63 tests, with 3 existing deprecation warnings).

## Legacy Pie Day setup-state compatibility — 2 December 2026

- **Purpose:** Restore compatibility for older Pie Day event records saved with `setup` after the 2.3.7 pre-start chooser flow was introduced.
- **Affected area:** Legacy pre-start drafts now remain in the chooser flow, with saved-bakery menus editable without opening ordering; an explicit Start Pie Day action starts the existing draft.
- **Workflow safety:** Loading an old draft and saving its reusable bakery menu do not rewrite its lifecycle or run an automatic database migration. The record stays `setup` until staff explicitly start it, while intentional config and active-menu changes retain their existing route semantics.
- **Verification:** Focused `PieDayAdmin` tests passed (18 tests); focused temporary-database Pie Day backend tests passed (16 tests); safe verification passed (65 tests, 3 existing deprecation warnings); and `git diff --check` passed.

## Surface Go checkout and saved Pie Day menu fixes — 2 December 2026

- **Purpose:** Keep the standard ordering canvas usable under the seasonal frame and let the committee maintain reusable bakery items without opening a Pie Day event.
- **Affected area:** The ordering page now bounds its fixed POS workspace beneath the decorative holiday band so the cart total and checkout action remain reachable on short Surface Go screens. Pie Day administration can edit, add, archive, and remove items from a selected saved bakery profile while the event is still not started.
- **Workflow safety:** Seasonal changes remain presentation-only. Saved bakery edits use the existing bakery-profile update route; event menus and finalized or review-locked records remain protected by their existing lifecycle rules.
- **Verification:** Production frontend build compiled; 20 tracked frontend suites passed (76 tests); the safe backend suite passed (63 tests); and browser QA confirmed the checkout action at 1280x720, 1024x600, and 800x600.

## Surface Go seasonal layout recovery — 2 December 2026

- **Purpose:** Restore access to lower-page actions after the 2.3.4 holiday frame made the seasonal chrome too tall for the official Surface Go landscape screen.
- **Affected area:** The shared app scroller allows vertical and horizontal touch gestures, and Christmas, Halloween, and Matariki headers compress below 860px high while retaining their recognisable decorative frame. Inventory filters stack before the large-screen breakpoint, the blacklist checkbox is keyboard-labelled, and receipt cropping offers a full-photo keyboard/touch path.
- **Workflow safety:** The seasonal changes stay outside the data layer; decorative layers remain pointer-safe, scrollable content remains in the existing page flow, and larger screens keep the full festive treatment. The receipt fallback still sends the original image through the existing OCR path without inventing lines.
- **Verification:** Production frontend build compiled; 20 tracked frontend suites passed (75 tests); the safe backend suite passed (63 tests); and visual QA covered all three themes at 1280x720 and 800x1280, including scrolling to Finance, Pie Day, and Settings actions. The preserved untracked Inventory fixture still needs to enter the required physical count before asserting its move payload.

## Immersive seasonal frame overhaul — 27 November 2026

- **Purpose:** Bring the approved No.2 seasonal direction into the live app as a full visual frame rather than a colour swap with a few isolated motifs.
- **Affected area:** The shared PageContainer decoration layer now gives Christmas a Kiwi summer picnic treatment with gingham, canopy, bunting, lights, candy-cane edging, and gifts; Halloween gets a moonlit web, pumpkin, bunting, and striped frame; Matariki gets a starry night, woven geometry, constellations, and star clusters.
- **Workflow safety:** The overhaul is CSS-only over the existing inert banner and decoration layer. React layout, controls, routes, data, touch targets, semantic status colours, reduced-motion behaviour, and forced-colour fallback remain unchanged.
- **Verification:** Focused theme and PageContainer decoration tests passed (3 tests), the production frontend build compiled, `git diff --check` passed, and Edge screenshots were inspected at 1440x1000 for all three packs plus 390x844 for Christmas.

## More visible seasonal themes — 27 November 2026

- **Purpose:** Make the selected holiday theme immediately recognizable instead of relying mainly on a small colour shift.
- **Affected area:** Every existing PageContainer now gets a theme-only banner and stronger CSS decoration: garland and lights for Christmas, moon/bats/pumpkin cues for Halloween, and a star-cluster/woven-edge treatment for Matariki.
- **Workflow safety:** The banner and motifs are decorative, pointer-safe, and outside the content layer; navigation, controls, data cards, status colours, and touch layouts are unchanged. Forced-colour mode hides the decoration, and narrow screens reduce edge density.
- **Verification:** The focused PageContainer decoration test passed and the production frontend build compiled successfully.

## Shared committee access, combined stock moves, and seasonal interface — 26 November 2026

- **Purpose:** Simplify the committee's Merch entry, make the supermarket-to-shelf workflow match the way stock is actually handled, repair receipt reading when OCR finds no text, and give the saved themes a restrained decorative treatment.
- **Affected area:** The Committee PIN now authorises SQN Merch and hands its short-lived session from Committee Login to Committee Home. The separate Social Club Merch PIN setting is no longer exposed; the legacy database column remains only for compatibility.
- **Inventory safety:** Move from storage now requires the current Ready/shelf/fridge count, records the signed variance and optional note, and applies the Storage-to-Ready transfer atomically. A stale count or unresolved Policy 2 price choice produces no partial write. Existing Storage callers that do not send a physical check keep their previous path.
- **Receipt safety:** Local receipt OCR accepts JPEG, PNG, and WebP image parts only, handles RapidOCR's valid no-detection result, retries once with conservative contrast/upscaling, caps previews at twelve parts, and keeps PDFs or unsupported files available for manual entry without inventing lines.
- **Interface:** Seasonal themes add static, pointer-safe decorations for Standard, Christmas, Halloween, and Matariki while retaining semantic status colours, focus states, forced-colour support, reduced-motion behaviour, and touch layouts. The duplicate Inventory summary block was removed.
- **Verification:** The focused backend workflow/quality suites passed (47 tests) and the documented safe backend suite passed (63 tests). Frontend auth, theme, receipt, and Merch handoff tests passed (17 tests); the preserved pre-existing Inventory test still expects the old move payload and does not enter the required physical count. The production frontend build compiled after the hook-dependency cleanup; Electron/release checks passed (18 tests).

## Merch, inventory audit, and employee identity safeguards — 26 November 2026

- **Purpose:** Add the requested Social Club merch workflow, physical stock reconciliation, asset-value visibility, seasonal themes, and a safe repair path for duplicate employee cards.
- **Affected area:** Added PIN-gated SQN Merch management and employee purchases, separate auditable Merch Bills in billing exports, physical-count variance records, asset summaries, Settings controls, and duplicate-card resolution/import matching.
- **Data and workflow safety:** Merch purchases retain price-at-time snapshots and join the next billing cycle; physical checks replace only the confirmed location quantity and append an audit record; frozen billing history remains unchanged; merged cards become linked audit tombstones rather than being deleted.
- **Verification:** Focused new-workflow backend tests passed (4 tests), the full safe backend suite passed (63 tests), and the frontend production build compiled successfully.

## Pie Day reusable menu persistence - 10 November 2026

- **Purpose:** Replaced implicit Pie Day menu synchronization with an explicit committee save so event edits remain event-scoped until staff choose to update a reusable bakery profile.
- **Affected area:** Added a guarded linked-event `Save menu` workflow covering menu add/edit/archive/removal, configuration replacement, and workbook import without silently changing the saved profile.
- **Data safety:** Only an open `not_started` or `active` event linked to an active saved bakery can replace that profile; one-off, review, finalized, other-bakery, and historical records remain protected. No schema or installed database was touched.
- **Verification:** Safe backend verification passed (63 tests); focused `PieDayAdmin` regression tests passed (7 tests); the production frontend build compiled; the release-note gate and `git diff --check` passed.

## Searchable dropdown development-overlay fix - 17 August 2026

- **Purpose:** Prevented Chromium's benign ResizeObserver cycle notification from being promoted into Create React App's full-screen runtime-error overlay when a searchable dropdown opens, including the saved-bakery chooser in Pie Day administration.
- **Scope and safety:** The development-only filter matches only the two standard ResizeObserver loop messages. Other browser errors still reach the normal error reporting path. Dropdown layout, keyboard and screen-reader behaviour, backend APIs, stored data, billing, inventory, and Pie Day records are unchanged.
- **Verification:** Focused frontend regression coverage confirms both benign messages are suppressed while an unrelated runtime error passes through unchanged.

## Release frontend component restoration - 16 August 2026

- **Purpose:** Restored the four shared React controls referenced by the 2.2.0 interface but omitted from its tagged source: status badges, state panels, segmented controls, and searchable selects. The missing files caused the automated Windows release build to stop before Electron packaging.
- **Compatibility:** The restored controls support the existing default and named imports, current semantic variants, retry actions, accessible radio-group behavior, controlled searchable popovers, custom option accessors, and caller-supplied classes and test hooks.
- **Safety impact:** This is a frontend build and interaction repair only. It does not change backend routes, database schema, installed data, balances, billing cycles, inventory records, Gmail configuration, or update credentials.
- **Verification:** All 15 frontend suites passed with 61 tests, the React production build compiled successfully, and `git diff --check` passed. No local installer was built or installed; the verified GitHub workflow remains responsible for packaging and publishing.

## Functional reliability audit - 13 August 2026

- **Purpose:** Corrected five confirmed workflow failures found while exercising JoeRoom from staff and committee perspectives: dialog dropdowns hidden behind modals, startup failures being mistaken for incomplete setup, Escape leaving the ordering screen instead of closing Browse, direct Pie Day entry without a selected card crashing the app, and same-employee order edits using a stale balance.
- **Data safety:** Same-employee order edits now re-read the employee after reversing the saved order, so the replacement total is applied to the current balance. No database schema, frozen billing snapshot, exported order, or installed JoeRoom data was changed. The intentional duplicate employee card in Recently used and the full directory was preserved.
- **Verification:** The safe temporary-database backend suites passed (58 tests), all frontend suites passed across the consolidated and focused runs (32 suites/107 tests), the production build compiled, and `git diff --check` passed. Isolated browser QA confirmed a dialog dropdown at layer 65 was the clickable top element and confirmed balances of $1.50 after a same-employee edit and $0.50 after deleting the replacement order.
- **QA boundary:** First-run setup, staff ordering, employee management, inventory transfer, billing freeze/post-freeze purchasing, settings, committee navigation, and key Pie Day controls were exercised against a disposable SQLite database. Gmail/OAuth delivery, a real completed Master workbook, packaging, and the installed Surface app were not exercised.

## Vibrant semantic color refresh - 12 August 2026

- **Purpose:** Rebalanced the light interface with a soft lilac canvas, warm working surfaces, a brighter cobalt primary, and distinct work-area accents while preserving the existing dark text and typography hierarchy.
- **Affected areas:** Updated the shared color tokens, chart palette, documented design system, and committee-home work-area icon accents. Credit, overdue, warning, success, Beer Shout, and Pie Day retain distinct semantic meanings.
- **Preserved behaviour:** No routes, APIs, payloads, touch-target sizes, business logic, billing rules, inventory rules, Pie Day lifecycle rules, or database schema changed.
- **Verification:** All audited text and solid-color combinations meet WCAG AA contrast; focused ordering, committee-home, and status-badge tests passed (3 suites/9 tests); and the frontend production build compiled successfully.
- **QA safety:** Browser QA was stopped when temporary-database isolation could not be confirmed. No successful mutation or database write was completed during that attempt.

## Surface Go 3 frontend redesign - 12 August 2026

- **Purpose:** Completed a full React UI and shared-component redesign for the Surface Go 3 with a light cobalt local-first visual system, touch controls of at least 56px, and clearer status, credit, and overdue semantics.
- **Affected areas:** Updated the entire React UI and shared component system across first-run setup, employee selection and ordering, committee administration, inventory/restock, billing/reporting, Pie Day, settings, dialogs, loading/error/empty states, focus handling, and searchable keyboard listboxes.
- **Preserved behaviour:** Employee ordering, committee admin, inventory/restock, billing/reporting, Pie Day, settings, existing routes, APIs, payloads, test IDs, and business rules remain preserved.
- **Workflow and data safety:** No backend or database schema was changed, and no installed or live database was touched. The redesign does not change stored data, APIs, payloads, or business rules.
- **Browser verification:** QA used a brand-new temporary workspace SQLite database only at 1280x853 and 1920x1080. It exercised first-run setup; employee selection, credit, and blacklist; a $5 order; hardware-key PIN login; committee dashboard; billing-confirmation Escape/focus return; Inventory SearchableSelect arrow selection; Pie Day setup; Settings/Escape navigation; touch-target measurement; and horizontal-overflow checks. No browser console errors were found.
- **Automated verification:** The complete frontend suite passed (30 suites/101 tests), the production build compiled successfully with no warnings, the release-note guardrail tests passed (5/5), and the focused SurfaceUpdateNotesDialog test passed (1/1).

## Pie Day review view separation - 12 August 2026

- **Purpose:** Fixed Pie Day review tabs so Aggregate review shows only combined bakery quantities and totals, while Individual orders shows only per-employee orders.
- **Safety impact:** No API, data, or lifecycle behaviour changed.
- **Verification:** The focused `PieDayAdmin` test suite passed (6/6).

## Pie Day bakery workflow — 7 August 2026

- **Purpose:** Replace the shared Tuesday Pie Day workbook with a controlled, shared-laptop workflow inside JoeRoom.
- **Affected area:** Employee card selection, ordering, committee bakery/menu administration, Pie Day review/finalization, refunds/history, and billing export.
- **Completed behaviour:** The committee or staff can maintain reusable bakery profiles and menus, choose the bakery on Tuesday morning to start the event, and employees open the separate Pie Day bakery menu from the ordering-screen action. Employees can review or replace their own order, with an exact charge shown before confirmation.
- **Catalogue import:** The committee can upload the legacy Pie Day Excel workbook, preview each bakery and its priced menu items, then import or update reusable bakery profiles. The import updates saved profiles only and never silently changes an active Tuesday event.
- **Balance and billing safety:** Each submitted Pie Day order immediately reserves its exact dollar amount in the employee balance so the card reflects the pending bill. Replacements adjust only the difference; finalization releases the reservation without double-charging and writes an immutable separate ledger charge. The Tick Transfer workbook adds a separate `Pie Day Bills` dollar column, while ordinary ticks, frozen cycle snapshots, and Excel exports remain unchanged. Refunds are append-only negative ledger entries.
- **Committee controls:** Generating the in-app Pie Day review pauses ordering and provides aggregate item totals, employee totals, individual orders, and affected-order warnings in separate views. Cancelling the review reopens ordering; affected orders are marked for reconfirmation after menu changes. A bakery change requires cancelling/restarting the event, preserving the old event history and releasing its pending reservations. Pie Day review and finalization no longer create or download order workbooks; the legacy endpoint remains only for old records.
- **Finalization regression fix:** After a Pie Day is finalized, the completed event remains read-only while the committee can select an active saved bakery and start a separate next-event draft from the same administration screen. The finalized JSON totals, individual snapshots, refunds, and history are not modified. The employee setup action stays hidden for the rest of that Tuesday and returns on the next Tuesday only, including when an older status payload supplies only the completion timestamp.
- **History display cleanup:** Aggregate snapshots now show only the combined bakery item quantities, line totals, and combined total; individual order snapshots show each employee's total and the items they ordered. The finalized view no longer uses a sticky bottom read-only banner.
- **Review operator guidance:** The Pie Day review is labelled as a Pie Day order review and gives the committee a short confirmation checklist: verify combined quantities and prices, call the bakery using its saved phone number, cancel and regenerate if anything changes, then arrange pickup and finalize the event.
- **Item-level correction workflow:** The newest finalized Pie Day history entry now keeps each employee order collapsible and provides a touch-friendly **Refund or adjust this order** panel. The committee can set supplied quantities and actual prices per item; a lower total credits the employee, a higher total adds a Pie Day charge, and every correction is append-only. Older frozen history remains read-only, while an older unfrozen entry can still be corrected when its balance has not yet been exported.
- **Employee entry point:** The main card screen now shows a clear active/review/finalized Pie Day status. New orders use the full card directory, while viewing or editing an existing order opens a scrollable picker containing only cards with a current, non-cancelled order. Review and finalized selections open the order screen in read-only mode.
- **Committee entry point:** The employee Pie Day popup now uses one **Manage Pie Day** action that opens Pie Day administration directly and carries a whitelisted return target back to employee selection. Ordinary Committee Login continues to open the dashboard.
- **Verification:** The React production build and all 37 frontend tests passed. The required safe backend verification passed with 58 tests using temporary databases (including 9 Pie Day tests). The run reported only existing deprecation notices and a harmless workbook-reader cleanup warning.

## Billing email bundle and employee discount notice — 6 August 2026

- **Purpose:** Make a successful billing freeze deliver the unchanged tick-transfer workbook and the existing aggregate Sales Analysis PDF in one committee email, while warning employees at card selection when discounted menu items are active.
- **Affected area:** Billing freeze email delivery, reconciliation notifications, employee card selection, and committee billing guidance.
- **Safety impact:** The immutable cycle snapshot, price-based tick calculations, browser workbook download, and post-freeze open orders remain unchanged. Email delivery failures are reported as not sent without rolling back a committed freeze; if PDF preparation fails, the prior workbook-only email fallback remains available and marks the Sales Analysis attachment unavailable. Reconciliation no longer sends a duplicate automatic sales report; the manual sales-report email route remains available. Menu lookup is independent, so a menu request failure cannot block employee loading or card selection. The aggregate PDF remains free of individual employee names, cards, and purchase records.
- **Verification:** The frontend suite passed (14 tests), the production build passed, and `git diff --check` passed. The required safe backend script was attempted but could not start because this PC denied execution of `backend\\venv\\Scripts\\python.exe`; backend results therefore remain an environment limitation for this worktree.

## Packaged receipt OCR model fix — 2 August 2026

- Fixed the Windows backend bundle so RapidOCR's ONNX models and runtime files are included in the installed application. The receipt reader was present in 2.0.1's interface, but the packaged backend could not initialise its model and always fell back to manual entry.
- Added a safe 503/manual-entry response and a local diagnostic log when the OCR engine cannot initialise or read an individual image. Receipt contents, paths, and application data are not logged.
- No database migration or data-file change is required. Existing restock records, inventory, balances, billing cycles, and receipt attachments remain untouched.
- Verification: the new regression test passed with the safe backend suites (47 tests), the PyInstaller archive contains all three OCR ONNX models, the React production build passed, and the NSIS installer plus `latest.yml` and `.blockmap` passed the release-artifact check.

## Storage transfer and restock navigation fixes - 31 July 2026

- Fixed Storage-to-ready transfers from both Inventory stock views. The confirmation button had been passing its browser click event as an invalid price decision, so the backend rejected an otherwise valid move.
- Committee members can now deliberately select legacy Storage stock that predates Restock History. For a dated batch, they must choose either to keep the current JoeRoom price with no queued change, or use the batch's planned price under Policy 2.
- Restock pricing now distinguishes a selected zero-price/new menu item from a genuinely unselected line, and exact visible item names are reconciled before pricing and saving.
- Added Escape-key navigation: Escape closes the top open dialog first, moves back one step in the restock workflow, or returns to the appropriate previous JoeRoom screen.
- These changes add no database migration and do not alter completed purchases, frozen billing cycles, employee balances, Excel exports, or existing menu prices. The frontend test suite (11 tests), production build, and Python syntax compilation passed. The isolated backend suite could not run on this PC because execution of the repository virtual-environment interpreter was denied; new temporary-database regression cases were added for the next available test run.

## Restock, Storage, and Policy 2 demo - 30 July 2026

- Added a Surface Go 3-friendly committee demo for a guided restock workflow. A supermarket run can contain multiple receipt photos/PDFs and manually entered lines; package quantities are converted into units, then matched to an existing JoeRoom item and saved into Storage.
- The Match items step can now create a genuinely new JoeRoom menu item without leaving the restock. It starts with no ready-to-sell stock, is attached to the selected receipt line, and receives its stock only when the restock is saved into Storage.
- Completed restocks can be corrected from Restock History without deleting the original record. Corrections retain an append-only before/after record and reason, update remaining Storage quantities and supplier costs safely, and never rewrite past purchases or frozen billing. A mistaken line can also be removed from Storage, with an explicit option to remove its still-unsold fridge stock when safe.
- Receipt images are now actually read before the review screen opens by a stronger free, on-device OCR model. The app shows reading progress, the recognised raw text, and clearly marked draft lines; unreadable images and PDFs show an explicit manual-entry fallback. OCR never guesses pack sizes or product mappings.
- For a photo containing several receipts, committee members now mark each receipt area before local OCR runs. JoeRoom crops and reads the regions separately, then uses supplier-aware parsers for the Costco and Pak'nSave formats, including Costco pack rows and Pak'nSave quantity/price rows. This avoids combining unrelated receipts into one unusable draft.
- Added a dedicated Storage and Restock History view. Storage shows current physical stock by received line, supplier unit cost, selected future sale price, and a large touch-friendly Move to fridge action. Restock History keeps the supermarket run, receipt references, supplied lines, quantities, and costs together.
- Implemented the Treasurer-approved mixed-stock Policy 2: if differently priced but physically indistinguishable stock is added to a non-empty fridge/shelf, all mixed ready-to-sell stock retains the old sale price until it is empty. The selected future price is then applied. Every completed order remains recorded at its original immutable price, so frozen billing cycles and official Excel exports are unaffected.
- Archived menu items now remain in historical sales totals but are excluded from the current 28-day/no-sale review queue.
- Verified with the isolated temporary-database billing and quality suites (44 tests) and a production frontend build. This is an uncommitted local demo; it has not been packaged, installed, or released.

## Committee sales PDF dashboard - 28 July 2026

- Replaced the plain-text Sales Analysis export with a landscape committee dashboard: headline sales figures, a period sales trend, category mix, top products, an attention summary, and a complete paginated item register. The same improved PDF is used when the committee emails the report.
- The PDF remains aggregate-only. It contains no employee names, cards, or individual purchase records, and does not alter billing cycles, tick-transfer workbooks, or Excel exports.
- Corrected report-status logic so lifetime no-sale and 28-day flags are measured as at the selected report end date. Newly introduced items remain out of the slow-sale queue for their first 28 days.
- Safe temporary-database tests passed (41 tests), and a rendered three-page export was visually checked using a temporary 22-item catalogue.

## Versioned in-app update-note finalization — 28 July 2026

- Corrected the release-note workflow after the published 1.1.0 dialog accidentally grouped the earlier Beer Shout work with the new committee sales tools. Beer Shout was implemented on 23 July 2026; it is now kept in its own historical release entry.
- Future staff-facing notes are drafted only in the `unreleased` block, then finalized with a chosen version and date before a release. The version command now refuses to create a tag unless that finalized version is the newest entry and no draft staff notes remain.
- This protects the accuracy of the in-app `What's changed` history. It does not affect the local database, billing cycles, Excel exports, ordering, or existing 1.1.0 installations.

## In-app update-note completion rule — 28 July 2026

- Added a durable agent requirement that every future update, improvement, or bug fix appropriate for users to know about is represented accurately in the app's `What's new` notes before its release is prepared. Changes affecting how staff or committee users see, use, or interact with JoeRoom are a common example, not the only trigger.
- The source of truth remains the `Joe Room Update — Unreleased` structured block below; `npm run prepare:release-notes` generates the frontend data used by the dialog. Internal-only maintenance stays out of staff-facing notes.
- This is a development-process safeguard only; it does not change the installed application, database, billing rules, or committee data.

## Beginner remote-release publishing guide — 26 July 2026

- Reworked the permanent complete guidebook into a version-neutral, step-by-step procedure for publishing a future remote update. It now explains where to open PowerShell, how to choose patch/minor/major version numbers, how `npm version <new-version>` creates the version commit and matching tag, and how to use GitHub Actions without running a local installer build.
- The instructions explicitly require reviewing `git status` and adding only the files from the intended change. They prohibit `git add .` and exclude local database folders, backups, secrets, OAuth files, installers, and build output.
- The matching Word and PDF guidebook copies were regenerated from the Markdown source. Structural checks confirmed the new publishing heading, generic version command, push command, and database warning in both files. Visual DOCX page rendering was not available because LibreOffice is not installed on this development PC.

## Installed-version display correction — 26 July 2026

- Settings previously displayed a stale backend constant (`1.0.1-beta.3`) even after Electron had installed a newer release. Electron now supplies its packaged application version when starting the local backend, so Settings reports the version actually installed.
- Focused Electron/updater tests and the safe temporary-database backend suites passed (39 tests). This correction requires a release newer than `1.0.2` to reach devices already running 1.0.2.

## Concise in-app update notes — 11 August 2026

- Grouped the large 2.1.0 Pie Day history into one major entry with three short outcome-focused bullets, and shortened the latest minor entries.
- Added a release-note guardrail and tests: unreleased staff notes are limited to five visible entries, 160 characters each, with no more than three bullets in a major entry.
- This changes only the staff-facing update summary and release process; application workflows, data, billing, and exports are unchanged.

## Joe Room Update — Unreleased

This structured block is the staff-facing summary bundled by `npm run dev` and
`npm run dist`. Add user-visible features, UI/UX improvements, and meaningful
behaviour changes as development completes. Do not add internal testing,
debugging, refactoring, or invisible fixes. Include a bug fix when it was
reported by a user and changes what staff experience. Each `minor` entry has
`text`, `type` (`improvement` or `bug`), `origin` (`user` or `internal`), and
`audience` (`staff` or `developer`). Only explicitly staff-facing entries are
shown in the app; developer entries remain technical history only. Keep this
staff-facing layer concise: group related work into no more than five visible
notes per release, use one outcome-focused sentence per note, and keep each
note under 160 characters. Larger releases should prefer one major entry with
up to three short bullets; detailed implementation history belongs below this
block.

<!-- JOE_ROOM_UPDATE_START
{
  "archive": [
    {
      "version": "2.3.10",
      "releasedOn": "2026-12-24",
      "major": [
        {
          "title": "Safer billing and card corrections",
          "bullets": [
            "Free items remain in billing as zero-tick audit lines, while $5.00 still maps to two $2.50 ticks.",
            "Saved workbooks stay recoverable after email or settings errors.",
            "Delete unused archived cards manually, or transfer ticks between two cards after confirming they belong to the same person."
          ]
        }
      ],
      "minor": [
        {
          "text": "Committee Home shows pending Merch, Pie Day and Beer Shout charges, and Merch bought after a freeze stays in the next cycle.",
          "type": "improvement",
          "origin": "internal",
          "audience": "staff"
        },
        {
          "text": "Seasonal themes leave more room for checkout on small screens, and Auto turns on Easter from Good Friday through Easter Monday.",
          "type": "improvement",
          "origin": "internal",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.3.9",
      "releasedOn": "2026-12-23",
      "major": [],
      "minor": [
        {
          "text": "Billing Cycles now shows what blocks a freeze and helps you download the saved workbook if the first download is interrupted.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.3.8",
      "releasedOn": "2026-12-02",
      "major": [],
      "minor": [
        {
          "text": "Old Pie Day pre-start drafts remain editable and startable after an update; JoeRoom does not run an automatic database migration.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.3.7",
      "releasedOn": "2026-12-02",
      "major": [],
      "minor": [
        {
          "text": "Pie Day setup now starts with one saved-bakery choice and keeps menu edits local until staff choose Save menu.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.3.6",
      "releasedOn": "2026-12-02",
      "major": [],
      "minor": [
        {
          "text": "Checkout stays fully visible on short Surface Go screens when a holiday theme is active.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        },
        {
          "text": "Committee members can edit saved bakery menu items without starting Pie Day.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.3.5",
      "releasedOn": "2026-12-02",
      "major": [],
      "minor": [
        {
          "text": "Holiday screens now keep touch controls reachable on smaller Surface displays, with two-axis swiping and an easy full-photo receipt option.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.3.4",
      "releasedOn": "2026-11-27",
      "major": [],
      "minor": [
        {
          "text": "Holiday packs now transform the whole screen with a Kiwi summer Christmas frame, a moonlit Halloween frame, and a starry Matariki frame.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.3.3",
      "releasedOn": "2026-11-27",
      "major": [],
      "minor": [
        {
          "text": "Holiday themes now add rich, recognisable decorations around existing screens, with Auto seasonal switching Christmas, Halloween, and Matariki by calendar.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.3.2",
      "releasedOn": "2026-11-27",
      "major": [],
      "minor": [
        {
          "text": "Seasonal themes now show a clear holiday banner with visible garlands, moon-and-bat, or Matariki star-cluster decorations around existing screens.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.3.1",
      "releasedOn": "2026-11-27",
      "major": [],
      "minor": [
        {
          "text": "Committee Home now opens SQN Merch with the existing committee PIN, so staff do not set up or enter a second Merch PIN.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        },
        {
          "text": "Inventory summaries now appear once, and Move from storage records the Ready shelf or fridge count with the stock transfer.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        },
        {
          "text": "Receipt reading now handles faint or unreadable photos safely and clearly marks PDFs and unsupported files for manual entry.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        },
        {
          "text": "Seasonal themes now add restrained Christmas, Halloween, and Matariki decorations while keeping status colours and controls clear.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.3.0",
      "releasedOn": "2026-11-26",
      "major": [
        {
          "title": "Merch, stock checks, and safer employee records",
          "bullets": [
            "Social Club members can manage SQN Merch and add auditable purchases to an employee's Joe Bill.",
            "Physical stock checks show asset values and record unexplained variances while correcting the confirmed quantity.",
            "Joe Bill imports recognise case and rank variants, and duplicate cards can be resolved without deleting history."
          ]
        }
      ],
      "minor": []
    },
    {
      "version": "2.2.2",
      "releasedOn": "2026-11-10",
      "major": [],
      "minor": [
        {
          "text": "Pie Day menu changes stay with the current event until staff choose Save menu to replace the saved bakery menu for future Pie Days.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.2.1",
      "releasedOn": "2026-08-17",
      "major": [],
      "minor": [
        {
          "text": "Saved bakery and other searchable dropdowns now open without a false full-screen error interrupting the screen.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.2.0",
      "releasedOn": "2026-08-13",
      "major": [
        {
          "title": "A clearer Surface Go 3 experience",
          "bullets": [
            "Larger touch controls, more readable supporting text, and clearer warning and feature colors make everyday actions easier to understand.",
            "Guided workflows now connect ordering, Pie Day, stock, billing, and reports more clearly.",
            "Clearer loading, error, empty-state, dialog, and focus feedback helps staff recover and stay oriented."
          ]
        }
      ],
      "minor": [
        {
          "text": "Pie Day review tabs now separate combined bakery totals from individual employee orders.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        },
        {
          "text": "Dropdowns, startup retry, Browse Escape, Pie Day entry, and same-employee order edits now recover correctly without balance errors.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.1.2",
      "releasedOn": "2026-08-11",
      "major": [],
      "minor": [
        {
          "text": "Exiting the Pie Day ordering menu now returns directly to employee selection, so staff do not have to pass through the regular ordering screen again.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        },
        {
          "text": "Failed Pie Day workbook imports now show a clear error instead of blanking the administration screen.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        },
        {
          "text": "What's changed now uses short grouped summaries so staff can scan the latest JoeRoom updates quickly.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.1.1",
      "releasedOn": "2026-08-10",
      "major": [],
      "minor": [
        {
          "text": "Pie Day sales history now collapses each event so the committee can scan totals and expand details when needed.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.1.0",
      "releasedOn": "2026-08-10",
      "major": [
        {
          "title": "Pie Day in JoeRoom",
          "bullets": [
            "Employees can order and edit bakery items in JoeRoom, while the committee sees clear combined quantities and prices before calling the bakery.",
            "The committee can finalize the confirmed order in-app; charges, history, corrections, refunds, and read-only reports stay together.",
            "Bakery profiles and menus can be imported and managed without creating a separate Pie Day Excel order sheet."
          ]
        }
      ],
      "minor": []
    },
    {
      "version": "2.0.3",
      "releasedOn": "2026-08-06",
      "major": [],
      "minor": [
        {
          "text": "Billing freezes now email the tick-transfer workbook and Sales Analysis PDF together, with downloads still available if delivery fails.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        },
        {
          "text": "The employee card screen clearly shows active discounts without blocking card selection if menu details cannot load.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.0.2",
      "releasedOn": "2026-08-02",
      "major": [],
      "minor": [
        {
          "text": "Receipt reading now works in the installed Windows app as well as development mode, with manual entry still available when an image cannot be read.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.0.1",
      "releasedOn": "2026-08-01",
      "major": [],
      "minor": [
        {
          "text": "Moving stock from Storage to Ready to sell now works reliably from both Inventory stock views.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        },
        {
          "text": "When moving stock, the committee can select legacy stock and can explicitly keep the current sale price or use the dated batch price under Policy 2.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        },
        {
          "text": "The Esc key now closes the current dialog or returns to the previous JoeRoom step or screen.",
          "type": "improvement",
          "origin": "user",
          "audience": "staff"
        },
        {
          "text": "Restock pricing now recognises selected new JoeRoom items correctly instead of reporting them as unselected.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "2.0.0",
      "releasedOn": "2026-07-30",
      "major": [
        {
          "title": "Clearer committee sales reports",
          "bullets": [
            "Exported Sales Analysis PDFs now open as a visual dashboard with key sales figures, category and top-item charts, and an easy-to-read committee summary.",
            "The complete menu-item register now continues across pages, with accurate slow-sale and new-item status while keeping individual employee purchase details private."
          ]
        },
        {
          "title": "Easier restocking and Storage",
          "bullets": [
            "Committee members can record a supermarket run with several receipt photos or PDFs, enter and match package lines, choose future sale prices, and send all received stock to a dedicated Storage view.",
            "Receipt photos are read into reviewable draft lines, with the recognised text shown for checking and a clear manual-entry fallback when a receipt cannot be read.",
            "When identical new stock is put into a non-empty fridge at a different selected price, JoeRoom keeps the mixed items at the existing price until the fridge is empty, then applies the new price.",
            "Before mixing another differently priced restock batch, the committee sees the current fridge price plus each batch's restock date, quantity, and proposed next price, then chooses the one price that will apply next.",
            "The Inventory move screen now shows the current fridge price and the selected storage batch's planned price before stock is moved. Restock History is clearly named separately from the Storage stock control.",
            "Receipt lines now cautiously preselect a matching active JoeRoom item when the receipt name has one clear match. Ambiguous descriptions remain unselected for committee review.",
            "Each Storage batch now shows its received date directly, including a safe date recovered from older restock record numbers, making identical items with different costs or planned prices easy to distinguish.",
            "Restock pricing now reliably retains a selected JoeRoom item when moving between steps, including when its matching name is already visible in the search field.",
            "Stock already recorded in Storage before Restock History was introduced remains movable after an update and keeps its existing JoeRoom price; it is not retroactively assigned a guessed batch, date, cost, or future price."
          ]
        }
      ],
      "minor": []
    },
    {
      "version": "1.1.1",
      "releasedOn": "2026-07-28",
      "major": [
        {
          "title": "Accurate update history",
          "bullets": [
            "The What's changed screen now keeps earlier Beer Shout work separate from the committee sales-tools update, with the correct release history."
          ]
        }
      ],
      "minor": []
    },
    {
      "version": "1.1.0",
      "releasedOn": "2026-07-28",
      "major": [
        {
          "title": "Smarter committee sales tools",
          "bullets": [
            "Search sales by person, item, date, category, or discounted purchases, then review a complete sales overview including items with no sales.",
            "The committee can discount any item in $0.50 steps while staff see the original price, and can create or email a summary sales report without individual purchase details."
          ]
        }
      ],
      "minor": []
    },
    {
      "version": "1.0.1-beta.4",
      "releasedOn": "2026-07-26",
      "major": [
        {
          "title": "Beer Shout",
          "bullets": [
            "Start a shared, time-limited shout for alcoholic drinks.",
            "Ordinary items can still be paid for normally in the same order."
          ]
        }
      ],
      "minor": [
        {
          "text": "The Beer Shout action is easier to find while choosing a card or ordering.",
          "type": "improvement",
          "origin": "internal"
        },
        {
          "text": "Clearer prompts help avoid accidental large orders.",
          "type": "improvement",
          "origin": "internal"
        },
        {
          "text": "Recently used cards also stay in the employee directory, so they are easier to find.",
          "type": "improvement",
          "origin": "internal"
        },
        {
          "text": "Text, cards, and touch controls are larger and easier to use on the Surface.",
          "type": "improvement",
          "origin": "internal"
        },
        {
          "text": "The ordering screen keeps categories and your cart visible on wider displays, with more compact readable item cards.",
          "type": "improvement",
          "origin": "internal"
        },
        {
          "text": "The category list is more compact on wider screens, so common categories stay visible together.",
          "type": "improvement",
          "origin": "internal"
        },
        {
          "text": "Price groups are compact on wider screens, so the full list stays visible together.",
          "type": "improvement",
          "origin": "internal"
        },
        {
          "text": "Development previews now use the same 3:2 screen shape as the Surface Go 3.",
          "type": "improvement",
          "origin": "internal"
        },
        {
          "text": "Ordering and card selection are easier to use on the Surface.",
          "type": "improvement",
          "origin": "internal",
          "audience": "staff"
        },
        {
          "text": "Drinks now open normally when there is no active Beer Shout.",
          "type": "bug",
          "origin": "user",
          "audience": "staff"
        }
      ]
    },
    {
      "version": "Earlier updates",
      "releasedOn": "2026-07-22",
      "legacy": true,
      "major": [
        {
          "title": "A clearer cart while ordering",
          "bullets": [
            "Your cart remains easy to find while you choose food and drinks.",
            "The cart shows the number of items and current total."
          ]
        },
        {
          "title": "Safer card and menu clean-up for the committee",
          "bullets": [
            "The committee can remove unused archived test or duplicate cards and menu items.",
            "Records that are needed for orders or billing stay protected."
          ]
        },
        {
          "title": "More flexible billing dates",
          "bullets": [
            "The committee can label a billing cycle with its real start and end dates.",
            "Purchases remain protected while a billing cycle is prepared."
          ]
        },
        {
          "title": "Easier ordering on the Surface Go",
          "bullets": [
            "The ordering screen is arranged to be easier to use on the Surface Go.",
            "Food and drink categories are easier to reach while keeping your order visible."
          ]
        }
      ],
      "minor": []
    }
  ],
  "unreleased": {
    "major": [],
    "minor": []
  }
}
JOE_ROOM_UPDATE_END -->

## Holiday decoration packs — 27 November 2026

- Reworked the seasonal decoration layer into three recognisable packs around
  the existing page content: Kiwi summer Christmas picnic, friendly Halloween,
  and Matariki star sky.
- Kept the packs inert and outside the content layer so navigation, data,
  status meaning, focus states, and touch controls remain unchanged.
- Moved automatic theme resolution into a shared helper. Auto mode continues
  to use Christmas in December/January, Halloween in October, and Matariki in
  June/July.
- Verification completed: focused theme and decoration tests, production
  frontend build, and desktop/mobile headless visual checks.

## Remote Surface updates (26 July 2026 source change)

JoeRoom now has a packaged-app-only Electron update path for the public
`AVSQNJoeRoomProject/JoeRoom-Releases` GitHub Releases repository. The Surface
contains no GitHub token or local update-feed configuration, and
shows Committee Settings status for checking, downloading, ready-to-install,
or a non-blocking error. An update is installed only after the committee
selects **Restart to install**; it does not alter the SQLite database, billing,
or Gmail configuration.

The release maintainer can validate a local output folder before publishing;
it requires `latest.yml`, the NSIS installer, and its blockmap. Focused Node
tests cover feed validation, local path selection, updater status/restart
rules, six-hour periodic checking, non-sensitive lifecycle logs, release-artifact
validation, and a legacy-database pre-migration snapshot. The frontend update-card test and
production frontend build are recorded only after they are run. Packaging,
public-host upload, and installed-Surface smoke testing remain release steps.

### Release publishing correction (26 July 2026)

The first public prerelease exposed an electron-builder publishing race: its
installer reached GitHub while the matching `latest.yml` and blockmap did not.
The workflow now builds without direct publishing, validates the complete local
update set, creates or reuses one public prerelease through GitHub CLI, and
uploads the installer, blockmap, and manifest together. The workflow-only
`RELEASE_REPO_TOKEN` remains the sole credential used for this action; the
installed app still has no token. A focused workflow-policy test and the
release-artifact/updater test suites passed locally. The partially uploaded
beta.4 release requires a re-run after the workflow correction or manual
completion with its local `latest.yml` and blockmap.

### Complete newcomer guidebook (26 July 2026)

Added a single beginner-first handover guide covering daily use, backups,
billing, Gmail, PC moves, remote updates, safe Git/GitHub maintenance, and
troubleshooting. It is kept in Markdown for maintenance, plus matching Word
and PDF copies in `docs` so a future committee or technical maintainer can use
it without needing a GitHub account or source-tool knowledge.

# 1. Project Overview

## Purpose of JoeRoom

JoeRoom is a shared Windows kiosk application for running a workplace social-club food and drink room. It lets a person choose or create a card, add food and drinks to a cart, and record an order. Committee members use separate administration screens to manage the roster, menu, stock, balances, billing, reports, backups, and settings.

JoeRoom replaces the informal purchase-recording part of the Joe Cabinet/Joe Room process. It does not replace the existing Joe Bill Manager workbook. The Master workbook remains the authority for official billing totals because it includes balances carried forward, payments, credits, subscriptions, and financial activity outside JoeRoom.

## Target users

- Employees and civilian staff using a shared Surface Go 3 kiosk to record purchases.
- New or visiting users who need to create a temporary or ongoing card without committee assistance.
- Committee members who may be non-technical and need guided, low-risk workflows.
- A trusted committee administrator using a four-digit PIN, rather than a multi-user enterprise identity system.

## Overall goals

- Make ordering fast, obvious, touch-friendly, and appropriate for a small tablet display.
- Keep important controls visible while browsing a long menu.
- Preserve financial and stock history rather than silently overwriting it.
- Integrate safely with the established Joe Bill Manager billing workflow.
- Keep the installed application self-contained and easy to move between PCs.
- Provide non-technical committee guides for routine operation, recovery, email setup, and updates.

## Business problem being solved

The historic process relied on people taking items and the committee later transferring ticks into Joe Bill Manager. Earlier export behaviour could mark orders as exported and reset app balances before the official workbook had calculated the final totals. That risked losing later purchases and displaying incorrect balances.

The current design freezes a snapshot of waiting JoeRoom orders, creates a tick-transfer workbook, keeps new orders for the next cycle, then reconciles the official `Print BILLS` totals back into JoeRoom. This preserves the committee's existing financial process while giving the room a reliable digital operational record.

# 2. Chronological Development Timeline

## Post-baseline Codex operating guardrails (23 July 2026)

### Agent guidance and safe local verification

A root `AGENTS.md` was added to keep future Codex work consistent across the
home and work development PCs after the repository is pushed and pulled. It
records the live-data boundary, the billing-cycle rules, model-routing roles,
and the required verification approach. It also requires this development
history to be updated for significant completed implementations or functional
updates, while keeping investigations, unverified work, and minor housekeeping
clearly separate.

The new `scripts/verify-safe.ps1` command runs only the focused local backend
test suites for billing cycles and quality-of-life updates. Those suites create
temporary SQLite databases before importing the application, so the command
does not use the installed JoeRoom database. The command was verified with 15
passing tests; it reported three existing dependency deprecation warnings.

This guardrail setup did not change staff-facing application behaviour,
billing logic, database schema, production data, Electron packaging, or the
installer.

## Surface update notes (23 July 2026 source change)

**What was built:** Employee Selection now has an optional `What's new` button
that opens a touch-friendly, read-only display of four dated staff-facing
entries. The entries are bundled frontend data and their dates are formatted
for New Zealand.

**Why:** Surface users can check meaningful recent changes without an automatic
pop-up interrupting repeated daily ordering.

**Safety decision:** The dialog is offline and static only. It does not call
the backend or use the database, login, settings, employee or card selection,
orders, balances, billing, inventory, or backups. This source change is not an
installer release; add the next staff-facing note for this button only when a
tested installer is actually placed on the Surface.

**Verification:** Focused static-data and dialog tests passed (two suites, two
tests), and the frontend production build compiled successfully. Independent
task reviews also passed. Node's `DEP0176` deprecation warning remained an
existing, unrelated warning.

## Employee directory recent-card visibility (23 July 2026 source change)

**What was fixed:** Recently used employee cards now remain in their normal
alphabetical directory position as well as appearing in the Recently used row.

**Why:** The previous frontend-only de-duplication hid a card from the
directory after use, which made it look as though the card had disappeared.

**Safety decision:** This only changes which existing cards are displayed. It
does not change employee records, recent-card storage, orders, balances,
billing, or database data.

**Verification:** The frontend production build compiled successfully. Node's
`DEP0176` warning remained an existing, unrelated warning.

## Foundation before the current beta.3 work

### Local desktop conversion and SQLite foundation

The inherited project began as an Emergent-generated application that used MongoDB. It was converted into a local Windows desktop system using Electron, a local FastAPI backend, and SQLite. The migration removed the need for a separate database server on a committee device while preserving much of the older collection-like route logic through a SQLite access wrapper.

Electron packages the React user interface and starts a local backend. Source-mode and packaged-mode databases are deliberately different so development work cannot overwrite the live installed roster and billing records.

### Billing-cycle redesign

The unsafe balance-reset export was replaced with a frozen-cycle workflow. Freeze creates an immutable tick-transfer workbook and order snapshot; reconciliation imports official final totals from Joe Bill Manager. Purchases made after freeze are retained as the next cycle's open orders. This baseline also added permanent transfer/final-workbook snapshots, import preview checks, and backup/restore tooling.

### Beta.2 stabilisation

The inherited beta.2 baseline included employee search and recent cards, price groups and popular items, inventory improvements, archive/restore behaviour, backup and PC-transfer tools, production-data separation, and a fix for shutdown of the packaged backend.

## Beta.3 development work

### Employee self-registration, visitor cards, and committee notification

**What was built:** The employee-selection screen gained a `New here? Add your card` flow. It creates either a temporary visitor card or an ongoing roster card, then starts an order immediately. The backend exposes `POST /api/employees/self-register` and sends a non-blocking committee email notification.

**Why:** A new person should be able to order without waiting for a committee member, while the committee still receives visibility of the new card.

**Design decisions:** Temporary cards expire at the end of the local day and are hidden automatically without losing historical records. A notification failure does not prevent card creation; the person can still order and the committee can review the card later. New database fields are migrated in place for existing installations: `temporary`, `temporary_expires_at`, and `self_registered`.

### Blacklist correction

**What was built:** The blacklist timing logic now tracks its own threshold timer through `blacklist_exceeded_since` instead of reusing the lower balance-warning timer.

**Why:** A person who had been above the warning amount for a long time could otherwise become blacklisted immediately after only just crossing the higher blacklist amount.

**Problem and solution:** The warning and blacklist rules have different amounts and durations. The backend now refreshes blacklist state when the employee directory, card status, and ordering paths are used. Existing data is migrated conservatively by seeding the new timer once only for balances already over the blacklist threshold.

### Full-screen kiosk behaviour and Surface Go 3 layout work

**What was built:** Electron starts in borderless full screen with `F11` or `Ctrl+Shift+F` as a toggle. The minimum window size is 1024 by 720. Ordering controls were reorganised for the Surface Go 3: categories open in a drawer, the cart opens from an always-visible bottom action bar, the employee summary is compact, and search/sort controls remain outside the scrolling menu area.

**Why:** The Surface Go 3 is the chosen kiosk device. The previous layout let the top controls scroll away or visually overlap menu cards.

**Design decisions:** The compact toolbar is part of the fixed menu pane rather than a sticky overlay in the scrolling content. The larger duplicated employee card is desktop-only. The ordering header hides its non-essential clock, Quick Picks are a one-row horizontal swipe list rather than a tall grid, and menu cards are shorter while retaining large Add buttons. Searching resets to all menu items so a previous category does not accidentally hide a search result. The cart bar shows item quantity and total at all times, and the UI prevents a customer from adding more than the displayed available stock.

### Gmail API delivery instead of direct Gmail SMTP

**What was built:** Committee email alerts can use Gmail's HTTPS API using a local OAuth web-client configuration and token. The Settings screen saves the committee recipient addresses, accepts the Google client JSON, opens the standard browser for Google authorisation, reconnects Gmail when necessary, and sends a test email. SMTP remains a fallback only.

**Why:** The device/network could send ordinary email but could not reach `smtp.gmail.com` on port 587. Gmail App Password availability was also not dependable for the account.

**Problems and decisions:** Google initially returned `403 access_denied` because the app was in Testing and the sender account was not added as an approved test user. This is a Google Cloud configuration requirement, not a JoeRoom application error. The Gmail sender account must be added to the OAuth project's test-user list. Testing-mode refresh tokens can expire after roughly seven days, so the Settings screen offers Reconnect Gmail.

**Security decisions:** OAuth client JSON and token files live under `%LOCALAPPDATA%\JoeRoom`, never in the source tree. Client-secret files are ignored by Git. Do not put OAuth files, Gmail tokens, SMTP passwords, database files, or real backups into GitHub, email, or a public transfer folder.

### Employee feedback flow

**What was built:** The employee-selection screen has `Share feedback`. A user can select suggestion, improvement, or problem/bug, supply a message and optional contact details, and send it to the committee with `POST /api/feedback`.

**Why:** The employee kiosk is the natural point for reporting menu, usability, or hardware problems.

**Design decision:** Feedback is email-only; it is not silently stored in the database. The UI only reports success if email delivery succeeded. If email is not configured or cannot send, the user gets a clear error and can speak to a committee member.

### Committee login and dashboard redesign

**What was built:** The committee PIN screen was changed from an overly tall, centred keypad into a responsive two-column surface: clear committee context and PIN indicators on the left, a compact keypad on the right. The committee dashboard was redesigned as a management centre with status cards, routine management tools, reports/settings, and a prominent billing-cycle panel.

**Why:** The old PIN screen required scrolling on the target device and the dashboard incorrectly implied that all tasks were daily.

**Design decisions:** The dashboard calls billing a cycle workflow, not a fixed daily or fortnightly task. It uses status and management groupings: unbilled orders, restock, account checks, active cards, inventory, orders, employees, menu, reports, and settings. The login design avoids decorative gradients and keeps touch targets large.

### Employee-card and shared-header visual cleanup

**What was built:** Employee cards use flat, readable avatar colours instead of gradients, stronger status labels, balance states, and a clear `Start order` action. The shared application header is responsive: it reduces logo/title density and shows a compact clock at tablet widths.

**Why:** The old round/count-style affordances and visual decoration made the employee directory less clear on a kiosk. The wide header competed with important controls on the Surface Go.

### Billing export attachment email

**What was built:** Freezing a billing cycle now emails the generated tick-transfer `.xlsx` file as an attachment to the committee address while also downloading it locally and retaining it in the billing-cycle history. The backend responds with `X-Committee-Email-Delivery`, and the frontend reports whether email succeeded.

**Why:** The committee wanted the export to be delivered directly rather than requiring manual forwarding.

**Design decisions:** Local download and permanent snapshot remain mandatory fallbacks. A mail failure never cancels a successful freeze because freezing must not be rolled back after data has been safely snapshotted. CORS explicitly exposes the response header so the React app can show the correct result.

### Flexible billing-period dates

**What was built:** Billing Cycles now defaults the displayed period from the previous freeze date through the current local date, rather than assuming a 14-day fortnight. Start and end dates are editable before freeze. The selected dates appear in the cycle name, history, workbook, filename, and committee email.

**Why:** Actual committee cycles can be eight days, three weeks, or another interval. The meaningful period is the time between freezes, not a fixed calendar assumption.

**Safety decision:** Edited dates label the cycle; they do not filter orders. Every waiting, unexported order is frozen together, and the interface says so explicitly. This prevents a date edit from accidentally leaving purchases behind. The backend rejects invalid dates, start dates after end dates, and future end dates.

### Safe archive cleanup

**What was built:** Employee Management and Menu Management now offer a red **Remove** action for archived records. It requires two confirmations and calls dedicated permanent-delete endpoints rather than changing the meaning of the normal Archive action.

**Why:** Committee members need to remove accidental, duplicate, or test cards and products rather than leaving an ever-growing archive.

**Safety decision:** Permanent removal is allowed only for unused records. An employee is blocked if they have a non-zero balance, an order, or a frozen billing-cycle reference. A menu item is blocked if it has an order or inventory-history reference. In these cases Archive remains the correct outcome because reporting and billing must retain their original links.

### Shelf/fridge and storage stock locations

**What was built:** Menu items now hold separate `current_stock` (Ready to sell: shelf/fridge) and `storage_stock` counts. Inventory can adjust either location and provides a confirmation flow to move stock from Storage to Ready to sell. Menu setup, reports, and stock history show both locations. Inventory also has a finder bar for name/category search, active/archive and storage-state filters, and useful stock sorting.

**Why:** The physical Joe Room has both customer-facing shelves/fridges and reserve storage. A drink held at room temperature, for example, must not become orderable merely because it exists in storage.

**Design decisions:** Existing `current_stock` remains the sellable quantity, so existing databases keep their operational meaning after upgrade and receive `storage_stock = 0`. Orders, low-stock checks, and shopping lists continue to use only Ready to sell stock. Transfers write matching Storage-out and Ready-in history rows so the audit trail remains intelligible.

### Low-stock trigger and restock target

**What was built:** Menu items now have a `reorder_trigger_level` separate from `reorder_level`, which is now presented to committee members as the Restock target. Low-stock views, dashboard counts, reports, and the shopping-list workbook use the trigger to decide when to flag an item and use the target to calculate the suggested purchase quantity.

**Why:** One number cannot accurately express both “when should we be alerted?” and “how many should we have after shopping?” A drink may need attention when three cold bottles remain but the shelf should be replenished to ten.

**Compatibility and safety decisions:** Existing menu items receive a trigger equal to their existing reorder level on upgrade. New API clients that omit the trigger also default it to the restock target. The backend rejects a trigger higher than its target, preventing a low-stock item from producing a negative suggested purchase quantity.

### Print BILLS roster-removal reconciliation

**What was built:** A person present in a frozen JoeRoom cycle but deliberately absent from the returned Master `Print BILLS` workbook is now treated as a roster removal rather than an import failure. The preview lists them under **Cards removed from Print BILLS** and, after the committee confirms the import, archives their JoeRoom card.

**Why:** Committee members remove people from the Master workbook when they have left the official roster. The prior strict name-completeness check then blocked the whole billing cycle, even though the omission was intentional.

**Safety decision:** Unknown workbook names, duplicate rows, ambiguous names, and invalid totals still block reconciliation. A deliberate omission is shown in both the preview and confirmation rather than happening silently. Reconciliation does not invent a final Master total for the departed person: it preserves their existing JoeRoom balance, all orders, the frozen snapshot, and an audit list on the cycle, then prevents further kiosk purchases by archiving the card. The committee must not use roster removal as a way to erase or settle a balance.

### Documentation and folder hygiene

**What was built:** Root and `docs/` guides were rewritten for non-technical committee members. They cover normal operation, billing, email setup, backup/restore, PC transfer, release installation, feedback, and troubleshooting. Technical material is separated from committee-facing guides. Secret client files were removed from the source root and ignored.

**Why:** The committee needs to operate the program without reading code or using developer terminology, while future developers need safe release and data-handling instructions.

### Beta.3 build

**What was built:** `JoeRoom Setup 1.0.1-beta.3.exe` was built successfully after installing the missing PyInstaller build tool into `backend\venv`. The production frontend build and NSIS packaging completed, with the backend executable included as an Electron extra resource.

**Problem and solution:** `npm dist` is not an npm command; the correct command is `npm run dist`. The first attempt then failed because `backend\venv\Scripts\pyinstaller.exe` was absent. PyInstaller is listed in `backend\requirements-dev.txt`; install the development requirements or PyInstaller into the virtual environment before packaging. The build process can take several minutes; do not assume failure solely because a tool session times out while child packaging processes continue.

# 3. Architecture

## Frontend

- **Technology:** React 18, React Router, Axios, Tailwind CSS, CRACO/Create React App, Lucide icons, Sonner notifications, and date-fns.
- **Location:** `frontend/src`.
- **Key screens:** `EmployeeSelect.js`, `OrderingScreen.js`, `BillingExport.js`, `CommitteeLogin.js`, `CommitteeDashboard.js`, and `Settings.js`.
- **Shared UI:** `components/layout/AppHeader.jsx`, `components/layout/PageContainer.jsx`, and `components/ui/EmployeeCard.jsx`.
- **Session state:** `contexts/SessionContext` holds the selected employee, cart, cart totals, session activity, and ordering-session reset behaviour.
- **Network:** Axios points at `REACT_APP_BACKEND_URL` when supplied, otherwise `http://127.0.0.1:8000/api`.

The frontend is a kiosk UI. Employee users should not need committee knowledge to order. Committee users pass through the PIN flow and see administration functions.

## Backend

- **Technology:** Python 3.13, FastAPI, Pydantic, SQLModel/SQLAlchemy, openpyxl, requests, and PyInstaller for the Windows executable.
- **Location:** `backend/server.py` and `backend/database.py`.
- **API prefix:** `/api`.
- **Runtime:** In development, Electron starts `uvicorn server:app` using `backend\venv\Scripts\python.exe`. In a packaged app, Electron starts `resources\backend\JoeRoomBackend.exe`.

`server.py` contains the FastAPI routes, billing workbook generation/import validation, committee email helpers, local Gmail OAuth handling, backup/restore routes, and operation rules. `database.py` contains the SQLModel tables, storage-path selection, additive schema compatibility migrations, and a compatibility wrapper that gives route code collection-like asynchronous operations.

## Database

- **Engine:** one local SQLite database (`JoeRoom.db`).
- **Development location:** `backend\database\JoeRoom.db` unless `JOE_ROOM_DB_PATH` overrides it.
- **Packaged location:** `%LOCALAPPDATA%\JoeRoom\database\JoeRoom.db`.
- **Key tables:** settings, employees, menu items, orders, inventory history, export history, and billing cycles.
- **Billing snapshots:** `billing_cycles` stores immutable JSON employee/order details and binary transfer/final-workbook snapshots.

Additive compatibility migrations run in `create_db_and_tables()`. Do not replace that pattern with destructive schema recreation: installed databases must survive beta upgrades.

## Electron

`electron/main.js` owns the desktop lifecycle.

- Starts the FastAPI backend and waits for `/docs` to respond before opening the app.
- Loads React from `http://localhost:3000` in development and `frontend/build/index.html` when packaged.
- Starts in full screen, with F11 or Ctrl+Shift+F as the toggle.
- Opens Google authorisation in the normal system browser, not inside Electron.
- Refuses to start if something is already serving the local backend port.
- Synchronously terminates the backend process on close to avoid a lingering process and locked SQLite database.

## APIs and communication

The React app calls FastAPI over loopback HTTP. The main API groups are:

- Setup and Settings: `/setup`, `/settings`, Gmail client configuration, Gmail authorisation, and test committee email.
- Employees: list, create, update, archive/restore, safe permanent removal of unused cards, self-registration, warning status, Master import, and blacklist actions.
- Ordering: menu-item queries, popular items, order creation, order management, and Ready-to-sell stock updates.
- Billing: current cycle, cycle freeze, transfer download, Print BILLS preview, reconcile (including intentional Master-roster removals), final-bills download, and history.
- Data safety: backup, transfer-kit, and restore.
- Feedback: `POST /feedback`.

Email helpers choose Gmail API first when its OAuth token is ready; SMTP is only a fallback. The Gmail API uses `gmail.send` and the local OAuth redirect `http://127.0.0.1:8000/api/settings/gmail/oauth-callback`.

## Folder structure

```text
JoeRoom/
  backend/
    server.py                 FastAPI routes and business rules
    database.py               SQLite models, migrations, compatibility wrapper
    requirements.txt          runtime Python dependencies
    requirements-dev.txt      development/package dependencies, including PyInstaller
    JoeRoomBackend.spec       PyInstaller configuration
    tests/                    backend and workflow tests
  electron/
    main.js                   desktop lifecycle and packaged/development startup
  frontend/
    src/                      React screens, components, session state
    build/                    generated production frontend; do not edit manually
  docs/                       committee and technical guides
  dist/                       generated installer and unpacked app; do not commit
  package.json                root development, build, and Electron Builder config
  README.md                   high-level project introduction
  JOE_ROOM_MANAGER_GUIDE.md   committee-facing manager guide
  DEVELOPMENT_HISTORY.md      this developer handover
```

# 4. Features Implemented

## Employee ordering and session flow

- Searchable alphabetical employee directory, recent cards, initials/photos, balance state, and jump-to-initial navigation.
- Touch-first order screen with category/price browsing, menu search, sort controls, quick picks, cart drawer, quantity controls, stock checks, and total.
- Session activity handling returns the shared kiosk to a safe selection state after inactivity.
- Full-screen ordering shell for Surface Go 3 use.

Main files: `frontend/src/pages/EmployeeSelect.js`, `OrderingScreen.js`, `contexts/SessionContext`, and employee/order routes in `backend/server.py`.

## New and temporary employee cards

- A new person can create an ongoing card or temporary visitor card from the employee screen.
- Temporary cards expire at the end of the local day and are archived automatically when active cards are queried.
- The committee is notified by email when email delivery is configured.
- The person enters ordering immediately; email is informative, not a blocking dependency.

Main files: `EmployeeSelect.js`, `backend/server.py` self-registration route, and `backend/database.py` employee migrations.

## Employee feedback

- Employee users can email a suggestion, improvement, or problem/bug to the committee.
- Contact details are optional.
- The app does not display a false success if delivery fails.

Main files: `EmployeeSelect.js` and `POST /api/feedback` in `server.py`.

## Committee administration

- Four-digit committee PIN login with a responsive non-scrolling keypad.
- Committee Centre with current status, billing-cycle priority, routine management, reports, and Settings.
- Employee management, menu management, order management, stock/inventory, sales reports, inventory reports, and settings links.

Main files: `CommitteeLogin.js`, `CommitteeDashboard.js`, and relevant backend routes.

## Balance, warning, and blacklist rules

- Warning and blacklist thresholds/durations are configurable in Settings.
- Warning timing and blacklist timing are distinct.
- Blacklisted cards cannot start an order.
- Committee action can clear a committee-imposed blacklist when appropriate.

Main files: `server.py`, `database.py`, `EmployeeSelect.js`, Settings, and Employee Management.

## Menu, prices, and stock

- Active menu items have categories, price groups, prices, Ready-to-sell (shelf/fridge) stock, Storage stock, a low-stock trigger, a restock target, and archive state.
- Orders reduce only Ready-to-sell stock and affect the selected employee's balance.
- Inventory supports signed adjustments by location, Storage-to-shelf/fridge transfers, location-aware history, searchable/filterable inventory lists, trigger-based low-stock checks, target-based shopping recommendations, and a shopping-list export.
- Popular/quick-pick items are calculated from orders since the last billing export.

Main files: menu/inventory routes in `server.py`, `OrderingScreen.js`, Menu Manager, and Inventory screens.

## Billing-cycle workflow

### Freeze

- Freeze includes every waiting, unexported order, prevents a second cycle while the current one awaits final totals, creates a tick-transfer workbook, and stores a permanent snapshot.
- The date label defaults from the previous freeze date through today. Both dates are editable before freeze.
- Custom period dates affect cycle metadata, history, workbook text, filename, and email subject/body. They never filter the waiting order set.
- The tick-transfer workbook is downloaded locally and attached to a committee email when Gmail delivery is ready.

### Reconcile

- The committee uploads the saved Joe Bill Manager workbook containing `Print BILLS`.
- JoeRoom previews unknown/duplicate/ambiguous names, invalid totals, resulting balances, and intentional Master-roster removals before applying anything. Blocking import errors must be corrected; a clearly shown roster removal archives the corresponding kiosk card while retaining its record.
- Applying totals treats the official workbook total as authoritative, then adds purchases made after the freeze.
- Frozen transfer and final workbook copies remain downloadable from cycle history.

Main files: `BillingExport.js`, billing helpers/routes in `server.py`, `BillingCycleDB` in `database.py`, and `backend/tests/test_billing_cycles.py`.

## Gmail committee alerts

- Committee recipient address settings support multiple comma-separated recipients.
- Gmail OAuth client JSON is uploaded locally through Settings, then the normal browser completes authorisation.
- Alerts cover self-added cards, employee feedback, billing export attachments, and manual test email.
- Gmail API delivery is preferred because it uses HTTPS rather than a potentially blocked SMTP port.
- SMTP environment variables remain a fallback for an approved relay.

Main files: Gmail helpers and Settings routes in `server.py`, `Settings.js`, `electron/main.js`, and the committee handbook.

## Backup, restore, transfer, and documentation

- In-app ZIP backup and restore with safety-copy protection.
- PC-transfer kit containing database/manifest/instructions; the destination still needs the installer and a fresh Gmail connection if alerts are required.
- Committee handbook, quick-start, install, user guide, backup, Git, and manager guides updated for non-technical users.

Main files: backup/restore routes in `server.py`, Settings, `docs/`, and `JOE_ROOM_MANAGER_GUIDE.md`.

# 5. Major Technical Decisions

## Electron rather than a hosted website

Electron was selected because JoeRoom must run as an installable shared Windows kiosk with local data, no internal web hosting, and an existing Python/React codebase. Electron can start the local API, load the React build, run full-screen, and package the whole application into an NSIS installer.

## SQLite rather than MongoDB

MongoDB required a separate local service and configuration for a small single-device operational tool. SQLite provides a portable single-file database that works locally, is easy to back up, and suits the committee's installation model. SQLModel migrations are additive so upgrades preserve live data.

## Local-first, not falsely offline

Core room operations do not require internet. Gmail alerts and installing/download-related functions do. Documentation must not describe the entire product as offline because that would conceal the email dependency.

## Gmail API rather than direct Gmail SMTP

SMTP port 587 was not reachable from the device/network. OAuth plus the Gmail HTTPS API avoids that network constraint and avoids reliance on an App Password. It also introduces Google Cloud configuration, test-user approval, and token lifecycle responsibilities, all of which are documented for the committee.

## Joe Bill Manager is the billing authority

JoeRoom owns the Joe Room purchase record and transfer sheet. Joe Bill Manager owns the final balance because it processes broader club finances. Do not alter the Master workbook structure/macros as part of ordinary JoeRoom development.

## Immutable snapshots and all-open-order freeze

Freezing is a financial boundary. The project stores the generated transfer workbook and cycle inputs permanently. Orders after freeze are next-cycle orders. Custom billing-period dates are labels only; filtering freeze by a manual date would introduce a high risk of missing a purchase.

## Surface Go UI principles

The kiosk must work at a tablet width, not merely shrink a desktop dashboard. Preserve 48-56px touch targets, keep order controls outside scrolling content, favour drawers over permanently visible sidebars at compact widths, and avoid visual clutter. Use soft utility/POS styling, solid colours, readable status labels, and restrained animation rather than generic gradients or decorative panels.

## Data and credential separation

Installers must not contain `JoeRoom.db`. Packaged data lives in Local AppData. OAuth client/token files are local device configuration and must not enter Git or a general transfer kit. Git is source-history protection, not a backup for live data.

# 6. Bugs and Challenges

## Gmail App Password/SMTP delivery failure

- **Cause:** Google App Passwords were unavailable for the account and/or port 587 was blocked by the network.
- **Investigation:** Settings could be saved and the test button enabled, but delivery reported Gmail reachability failure despite normal internet/email use.
- **Solution:** Added Gmail OAuth and HTTPS API delivery, retaining SMTP only as fallback.
- **Lesson:** General internet access does not prove an SMTP port is reachable. Prefer the vendor's HTTPS API when a locked-down network is expected.

## Google OAuth access denied

- **Cause:** The Google Cloud OAuth project was in Testing and the sender account was not an approved test user.
- **Investigation:** Google showed `403 access_denied`, not a local JoeRoom error.
- **Solution:** Document the exact Google Cloud path: configure an External OAuth app, enable Gmail API, add the sender as a test user, use the required local redirect URI, then reconnect Gmail.
- **Lesson:** OAuth account policy is an external deployment dependency. Do not solve it by exposing credentials in the repository.

## Test email was disabled or could not send

- **Cause:** The UI correctly gated sending on recipient configuration and an available delivery method. Earlier wording made this look like an app fault rather than setup state.
- **Solution:** Settings clearly reports whether an address is saved, whether Gmail is connected, and which account is used. A test email remains available once configuration is complete.
- **Lesson:** A disabled action must explain the prerequisite in user language.

## Incorrect blacklist timing

- **Cause:** Warning and blacklist logic shared a timer even though their thresholds differ.
- **Solution:** Added a dedicated blacklist timer and refresh checks at card/list/order boundaries.
- **Lesson:** Business rules that look similar still need distinct state when their clocks have different meaning.

## Ordering controls overlapped scrolling menu content

- **Cause:** A sticky/scrolling layout allowed the browse/cart/employee area to cover or reveal parts of menu cards on a small display.
- **Solution:** Moved the compact command bar outside the menu scroll region, hid the duplicated large employee summary at compact widths, and retained search/sort in the fixed bar.
- **Lesson:** For tablet POS layouts, test scroll behaviour and occlusion, not just static screenshots.

## Committee PIN screen required scrolling

- **Cause:** The original tall centred keypad did not fit the intended display height.
- **Solution:** Replaced it with a responsive two-column layout and compact keypad.
- **Lesson:** Kiosk authentication must fit entirely on-screen; it is an entry point, not a marketing page.

## Dashboard incorrectly implied daily work

- **Cause:** The first Committee Centre wording labelled tasks as daily and billing as fortnightly.
- **Solution:** Reframed the dashboard around current status, routine management, and a billing cycle that runs whenever the committee freezes orders.
- **Lesson:** UI labels must reflect the real committee process rather than generic task-management language.

## Billing period was tied to order dates/fixed assumptions

- **Cause:** Cycle metadata was derived from minimum/maximum order date and UI wording assumed a fortnight.
- **Solution:** The default is now previous freeze date to current local date, with editable label dates. All waiting orders remain included.
- **Lesson:** Accounting-cycle labels and record-selection rules are different concerns; make that distinction explicit.

## Packaging failures

- **Cause:** `npm dist` was used instead of `npm run dist`, then the virtual environment lacked PyInstaller.
- **Solution:** Use `npm run dist`; install `backend\requirements-dev.txt` or PyInstaller into `backend\venv` before packaging. The final beta.3 NSIS installer was successfully produced.
- **Lesson:** Treat the packaging toolchain as a documented development dependency, and distinguish a top-level build timeout from a child packaging process still running.

# 7. Current Project State

## Confirmed working

- Local Electron application with packaged FastAPI backend and React frontend.
- Separate development and packaged SQLite storage paths.
- Full-screen Surface Go kiosk mode with keyboard toggle.
- Employee directory, search, recents, cards, cart, ordering, stock reduction, menu search/sort, and quick picks.
- Self-added ongoing and temporary cards with automatic temporary-card expiry.
- Employee feedback email flow.
- Distinct warning/blacklist timing and blacklist enforcement.
- Archive/restore plus protected permanent removal for unused employee cards and menu products.
- Separate Storage and Ready-to-sell shelf/fridge stock, with controlled transfer before an item becomes orderable.
- Committee PIN, Committee Centre, menu/employee/order/inventory/report/settings navigation.
- Billing freeze, transfer workbook, permanent snapshots, Print BILLS preview/reconcile, later-purchase preservation, editable cycle labels, and emailed tick-transfer attachment.
- Gmail API configuration and SMTP fallback code.
- Backup, restore, PC transfer, documentation, and secret-file Git hygiene.
- Focused backend checks: billing/date coverage passed 15 tests after the editable-date work; archive-cleanup coverage passed 10 tests in `tests/test_qol_updates.py`.
- Production frontend build, PyInstaller backend build, and the beta.3 NSIS installer build completed.

## Deployment state and verification still needed

- The beta.3 installer exists at `dist\JoeRoom Setup 1.0.1-beta.3.exe`.
- A real installed-app smoke test should still be performed after installation: open app, select employee, place a disposable test order, inspect menu/cart behaviour, log in to committee screens, check Settings, and close/reopen cleanly.
- Gmail sending on a real device depends on completing Google OAuth configuration for that device. The implementation is present, but a Google `access_denied` response will continue until the sender account is approved as a test user or the OAuth app is appropriately published.
- Do not treat an existing Gmail token as transferable. Reconnect Gmail on each new PC.

## Known deferred work

- No individual committee accounts, roles, salted password storage, or comprehensive audit log.
- No scheduled automatic backup process.
- No automatic retry queue for failed email; the app preserves the local result and reports delivery failure.
- No full schema-version ledger beyond the existing additive compatibility migrations.
- Create React App/CRACO has not been migrated to Vite.
- UI work remains iterative and should be evaluated on the actual Surface Go 3 after each sizeable change.

# 8. Future Roadmap

## High-value operational improvements

1. Perform a real beta.3 installer smoke test on the Surface Go 3, including full-screen exit/re-entry, screen rotation if used, touch targets, menu scrolling, cart drawer, and committee login.
2. Complete the Gmail OAuth configuration and verify new-card, feedback, test-email, and billing-attachment delivery end-to-end.
3. Add an email delivery history or small diagnostics screen that records success/failure without exposing sensitive message content.
4. Add a clear review view for self-registered and temporary cards so the committee can confirm or archive them quickly.
5. Continue refining inventory/menu management and employee-management filters based on committee use.

## Reliability and governance

6. Add automatic safety backups before reconcile, restore, bulk roster import, or other irreversible administrative actions.
7. Add a committee audit trail for balance edits, archive/restore/permanent removal, blacklisting, billing freeze/reconcile, and settings changes.
8. Add explicit schema versions and test migrations against representative old databases.
9. Add release automation/checklists that run focused tests, build backend/frontend/installer, and record installer version/date.

## Maintenance and security

10. If multiple committee administrators are required, design a role model and password hashing as a dedicated project rather than extending the four-digit PIN ad hoc.
11. Consider moving from Create React App/CRACO to Vite in a dedicated maintenance release, not together with billing changes.
12. Consider publishing the Google OAuth app only if the committee accepts Google's requirements; testing mode is free but requires periodic reconnects.

# 9. Development Philosophy

## Safety before convenience

JoeRoom holds money-adjacent records. Prefer preview before import, archive before delete, snapshot before mutation, confirmation before reconcile/restore, and local backup before an update or billing action. A clear blocking error is safer than a silent guess.

## Preserve the official billing workflow

Joe Bill Manager and its macros are outside JoeRoom's ordinary change scope. JoeRoom should produce transfer data and import official totals around that system. Do not reintroduce balance reset after freeze.

## UI and coding conventions

- Use React functional components and hooks; preserve existing test IDs when changing screens.
- Use Axios for API calls, Sonner for user feedback, and Tailwind utility classes for layout.
- Keep compact tablet controls outside scrollable content when they are required to complete an order.
- Use clear verbs and labels for non-technical committee users. Avoid wording such as "daily" or "fortnightly" when the real process is variable.
- Maintain large touch targets and avoid decorative gradients or generic centred-card layouts when they reduce kiosk clarity.
- Do not use `transition-all` for new interactive elements; target the changed property where practical.
- Comment non-obvious billing, migration, mail, or process-lifecycle rules.
- Preserve unrelated working-tree changes. Use `apply_patch` for source/document edits.

## Testing approach

Test in proportion to risk:

- Billing, email attachment, self-registration, and blacklist changes require focused backend tests.
- Parse changed JSX before relying on visual development reload.
- Build frontend before release and build the PyInstaller/Electron installer before declaring a beta ready.
- Test an installed app separately from development mode; they use different storage locations.
- Test backup/restore and billing imports with copies/disposable data, never the only live database.

Useful commands on a Windows development PC:

```powershell
# Install Python dependencies for development and packaging
backend\venv\Scripts\python.exe -m pip install -r backend\requirements.txt
backend\venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt

# Focused current backend checks
cd backend
venv\Scripts\python.exe -m pytest tests\test_billing_cycles.py tests\test_qol_updates.py -n 0
cd ..

# Development app
npm run dev

# Production installer
npm run dist
```

If `npm` is not on PATH in an automated environment, use the installed Node toolchain explicitly. On a normal development terminal, use `npm run dist`, not `npm dist`.

## Commit and release philosophy

- Keep commits focused: for example, `Add editable billing cycle dates` or `Improve tablet UI and email billing exports`.
- Review `git status` and `git diff --check` before committing.
- Never accidentally stage the live database, backups, transfer files, OAuth JSON/token, `.env`, or `dist/` artefacts.
- Push only with explicit user approval.
- Increment the package/backend version together before a new beta build.
- A beta is complete only after the installer is installed over representative data and smoke-tested.

# 10. Important Context

## Employee and card rules

- Display names should align with Joe Bill Manager. Military ranks/suffixes may matter; civilian names may not have one.
- Service number is optional but is the preferred stable identifier when available.
- A temporary self-created card expires at the end of the local day; an ongoing card remains active for committee review.
- Employee self-registration does not require an email success to proceed. Feedback does require email success before the UI confirms it was sent.

## Price and tick rules

- Direct tick prices are `$0.50`, `$1.00`, `$1.50`, `$2.00`, `$2.50`, `$3.00`, `$3.50`, `$4.00`, and `$4.50`.
- Every `$5.00` item becomes two `$2.50` ticks in the transfer workbook.
- Unsupported prices must be corrected before a safe freeze.
- Price group is not merely decorative; it supports menu browsing and the tick-transfer process.

## Billing workflow

```text
Employee places an order
        |
JoeRoom records order, stock, and provisional employee balance
        |
Committee chooses the billing-period label and freezes all waiting orders
        |
JoeRoom snapshots and downloads/emails the Tick Transfer workbook
        |
Committee pastes ticks into Joe Bill Manager and runs Print Bill Cycle
        |
Committee saves the completed Master workbook
        |
JoeRoom previews Print BILLS totals and applies only a clean import
        |
Official total plus after-freeze orders becomes the displayed balance
```

The displayed cycle period normally begins on the previous freeze date and ends today. The dates are editable because committee cycles vary. The order set is not date-filtered: all waiting orders freeze together.

```text
New JoeRoom balance = official Print BILLS TOTAL + purchases after freeze
```

Never reset balances at freeze. Never alter a frozen transfer to include later purchases. Never apply an import with unresolved preview errors. A deliberate removal from `Print BILLS` is the one non-blocking absence: confirm it only when the person has genuinely left the Master roster or their account was handled outside JoeRoom; the app archives the card and retains its balance/history.

## Stock workflow

Orders decrease only Ready-to-sell shelf/fridge stock. Storage stock is not orderable. Committee members use Inventory to add, remove, or correct either stock location with signed adjustments and optional reasons, and use **Move from storage** after items are physically placed on the shelf or in the fridge. Low-stock and shopping-list views are based on Ready-to-sell stock and are for replenishment, not automatic purchasing.

## Committee email and Gmail setup

- The committee address can contain multiple comma-separated recipients.
- The Gmail sender is configured separately and must approve OAuth send access in the normal browser.
- Required redirect URI: `http://127.0.0.1:8000/api/settings/gmail/oauth-callback`.
- Testing-mode Google OAuth requires the sender account to be an approved test user and may need a reconnect after token expiry.
- The device-specific files belong under `%LOCALAPPDATA%\JoeRoom`, not the repository or `JoeRoom\database` folder.
- Gmail sending covers self-added cards, feedback, tests, and billing tick-transfer attachments.

## Data movement and release workflow

1. Create an in-app backup or PC transfer kit from the installed app before an update or PC move.
2. Install the matching JoeRoom Setup EXE on the destination PC and open it once.
3. Restore the data in Settings.
4. Verify employees, balances, menu, billing history, and Settings before retiring the old device.
5. Upload OAuth client JSON and reconnect Gmail on the new PC if alerts are needed.

The installer updates program files. Live database and device email configuration are intentionally outside the program folder, so an ordinary installer update should not overwrite them.

## Blacklist controls and touch numeric entry — 24 July 2026

- Added a configurable immediate blacklist balance, defaulting to $200. A balance over this value suspends the card straight away while the separate $100-for-28-days timer continues independently and resets only when the balance returns to $100 or below.
- Added an explicit `Blacklist immediately` control to Edit Employee. It shows the existing committee blacklist status and cannot silently clear a suspension; Clear blacklist remains a separate deliberate action.
- Replaced committee-facing browser number spinners with large touch controls for balances, thresholds, stock, quantities, and Beer Shout amounts. Direct entry remains available through both the touch numeric keypad and an attached keyboard.
- Safety verification: focused immediate-blacklist and touch-control tests passed; backend temporary-database suites passed (39 tests); frontend production build compiled successfully. The installed committee database, Surface device, and real Master workbook were not accessed.

## Operating model

JoeRoom is a small social-club workplace service, not a public retail site. One shared device accepts purchases; the committee manages the operational and billing process. Design changes should keep that model simple, fast, recoverable, and understandable by committee members who are not software specialists.

## Beer Shout workflow — 23 July 2026

- Added a shared, time-limited Beer Shout workflow. Employees can start a shout with their own maximum amount and a 1-hour, 2-hour, or end-of-day duration, then confirm before it begins or ends.
- Alcoholic drinks now offer an explicit choice to use a selected active shout or buy normally. A shout-funded order remains in the recipient's history and stock records but costs the recipient $0; the shouter is settled separately when the shout ends.
- A Beer Shout checkout can now include ordinary items as well. Alcoholic drinks are covered by the selected shout, while all other items are recorded as a normal paid order for the employee in the same protected checkout. The cart clearly shows what the shout covers and what the employee pays.
- A shout now ends automatically as soon as its remaining balance cannot pay for any in-stock Alcoholic drink, so staff are never shown an active but unusable tab.
- The employee-selection screen shows active shout information and simple instructions for both starting a shout and using one. The ordering screen shows the shouter's own active tab and its remaining amount/time.
- Billing exports place a separate `Beer Shouts` sheet before Tick Transfer so the committee can manually add the finalized shout charges to Master without creating recipient ticks.
- Safety verification: backend temporary-database suites passed (37 tests); focused Beer Shout UI helper tests passed (6 tests); the frontend production build compiled successfully. The installed committee database, Surface device, and real Master workbook were not accessed.
