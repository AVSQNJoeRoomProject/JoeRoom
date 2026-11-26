# JoeRoom Complete Guidebook

## Start here

JoeRoom is a Windows app for running the shared Joe Room. It records orders, stock, employee balances, and the handoff to the Joe Bill Manager workbook. It is designed to keep working on the local Surface when the internet is unavailable. Internet is needed only for Gmail alerts and software updates.

There are two kinds of people who use JoeRoom:

- **Committee users** run the room through the installed app. They do not need GitHub, Git, Node.js, Python, or the source code.
- **Technical maintainers** change the source code, make installers, and publish updates. They must follow the safety steps later in this guide.

When in doubt: stop, make a backup, and ask before confirming a restore, deletion, large import, billing reconciliation, or update.

## Part 1 - Everyday use

### Start JoeRoom

1. Turn on the Surface and open **JoeRoom** from its shortcut.
2. Wait for **USER SELECTION**.
3. Confirm the Windows date and time look sensible.
4. Employees select their own card, choose items, open **Cart**, and submit the order.

Orders save immediately. Do not use another person's card.

### Committee area

Choose **Committee** on USER SELECTION, enter the committee PIN, and use the dashboard:

| Area | Use it for |
| --- | --- |
| Employee Management | Cards, roster imports, balances, archive/restore, blacklist actions. |
| Menu Management | Products, prices, categories, and stock settings. |
| Inventory | Deliveries, shelf/fridge stock, storage stock, and shopping list. |
| Billing Cycles | Freeze orders, create the transfer workbook, preview/import final totals. |
| Reports | Sales and inventory information. |
| SQN Merch | Manage merch items and add purchases to an employee's Joe Bill. |
| Settings | PIN, email, backups, restore, transfer, rules, and updates. |

Archive rather than delete a person or product with history. A removal is allowed only for unused archived test records.

The Committee PIN is also the PIN for **SQN Merch**. Open Merch from Committee Home after logging in and JoeRoom carries the short-lived access through without asking for the PIN again. Use **Settings > Update Committee PIN** when it needs to change; there is no separate Merch PIN.

Settings also includes **Standard**, named seasonal themes, and **Auto seasonal**. Seasonal themes show a clear holiday banner and themed decorations: garlands and lights for Christmas, moon-and-bat cues for Halloween, and a star cluster for Matariki. Status colours keep their meaning and touch controls stay clear.

### Stock

JoeRoom distinguishes **Storage** from **Ready to sell**. Only Ready to sell stock can be ordered. Record a delivery in Storage, then use **Move from storage** after items are physically placed on the shelf or fridge. Before the move is saved, enter the current Ready / shelf / fridge count. JoeRoom records any signed variance and applies the physical count and Storage transfer together; a stale count is rejected without a partial move, so recount and try again. Select the dated batch or **Legacy stock**, then choose whether to keep the current sale price or use the batch's planned price. Record a clear reason for manual stock changes.

For a supermarket run, use **Record a restock**. Add and, if needed, split receipt photos; review every drafted receipt line; match or create menu items; verify quantities and receipt totals; and choose a future sale price. Restock History retains the receipt, received date, supplier cost, and planned price for each stored batch. **Keep current price** prevents a later price change; **Use batch price** follows Policy 2 when differently priced batches are mixed. Existing Storage stock from before batch records appears as Legacy stock and remains movable at its current price. Press **Esc** to close an open dialog, go back one restock step, or return to the appropriate previous screen.

### Receipt-reading troubleshooting

Receipt photos are read locally on the JoeRoom PC; no receipt image is sent to an online OCR service. JPEG, PNG, and WebP photos can be read. PDFs and other formats remain attached for manual entry. Use a clear, cropped photo with the whole receipt visible, then review every suggested line. If a photo is faint or cannot be read, JoeRoom reports that no text was detected and keeps the workflow safe so you can enter the line manually. If every receipt suddenly falls back to manual entry after an update, restart JoeRoom and use **Settings > Software updates** to install the latest release before troubleshooting the photos themselves.

### Billing

JoeRoom does not replace Joe Bill Manager. Joe Bill Manager remains the authority for final totals.

1. In Settings, select **Download data backup**.
2. Open **Billing Cycles**, check the displayed period, then freeze the waiting orders.
3. Use the downloaded tick-transfer workbook in the normal Joe Bill Manager process. When Gmail is connected, the committee receives one email with that workbook and the aggregate Sales Analysis PDF for the selected period.
4. Save the completed Master workbook.
5. Upload it to the same JoeRoom cycle, read the preview, and fix every unknown, duplicate, ambiguous, or invalid match before applying.
6. Apply the final totals only when the preview is correct.

Freezing protects the order set. Later purchases remain for the next cycle. Negative final totals remain credits. Never remove somebody from `Print BILLS` merely to erase a balance.

## Part 2 - Protecting data and moving PCs

### Back up

Make a backup before an update, billing, a large import, a restore, or a PC move.

1. Committee > Settings > **Data Backup & PC Transfer**.
2. Select **Download data backup**.
3. Copy the ZIP to an approved USB drive or secure location away from the Surface.

Do not treat the Surface desktop as the only backup location.

### Restore

Restoring replaces the current JoeRoom data.

1. Close other JoeRoom windows.
2. Settings > **Restore JoeRoom data**.
3. Select the known-good backup ZIP or database file.
4. Type `RESTORE` exactly and confirm.
5. Restart when asked.

JoeRoom makes a dated safety copy first. Do not turn off the PC during a restore.

### Move to a new PC

1. On the old PC, choose **Download PC transfer kit**.
2. Put the transfer ZIP and current installer on secure storage.
3. Install JoeRoom on the new PC and open it once.
4. Restore the transfer ZIP in Settings.
5. Check employees, menu, balances, and a recent billing cycle.
6. Reconnect Gmail if used. Do not copy Gmail token files between PCs.

## Part 3 - Gmail and updates

### Gmail alerts

Gmail alerts are optional. They notify the committee about new cards, feedback, and billing exports. A freeze email contains both the tick-transfer workbook and the aggregate Sales Analysis PDF; the PDF has no individual employee names, cards, or purchase records.

Use Settings to save the committee address, upload the Google client JSON, choose **Connect Gmail**, complete the Google sign-in, and send a test email. Keep the Google client file and Gmail token private. Never email, commit, or upload them to GitHub.

### Receive an update on the Surface

The first updater-enabled release, `1.0.1-beta.4`, must be installed manually once. Afterwards:

1. Make a backup.
2. Settings > **Software updates** > **Check for updates**.
3. Wait for download to finish.
4. Finish active orders, edits, exports, and backups.
5. Choose **Restart to install** and confirm.
6. Reopen JoeRoom and check USER SELECTION, a disposable order, and Settings.

JoeRoom never checks for updates while running in development mode. A failed internet check must not stop normal local use.

## Part 4 - Technical maintainer handbook

### Plain-English glossary

- **Source repository:** the private `AVSQNJoeRoomProject/JoeRoom` GitHub project containing code and documentation.
- **Release repository:** the public `AVSQNJoeRoomProject/JoeRoom-Releases` project containing compiled update files only.
- **Commit:** a saved, named set of source changes.
- **Push:** upload commits to GitHub.
- **Tag:** a version label such as `v1.2.3`.
- **GitHub Actions:** GitHub's automated build machine.
- **Installer:** the Windows `.exe` used for the first manual install or recovery.

### Non-negotiable safety rules

- Never commit databases, backups, employee exports, OAuth files, `.env` files, passwords, PINs, or tokens.
- Never use `git add .`; add only the intended files.
- Never use force-push, reset, or restore to discard work you do not understand.
- The installed Surface database is `%LOCALAPPDATA%\JoeRoom\database\JoeRoom.db`. Do not edit, copy, or commit it as part of source work.
- `RELEASE_REPO_TOKEN` belongs only in the private repository's GitHub Actions secret. It must never be placed in code, settings, an installer, or a document.

### Set up a development PC

Install Git, Node.js/npm, and Python 3.13. Clone the private source repository, then from its folder run:

```powershell
npm install
cd frontend
npm install
cd ..
py -3.13 -m venv backend\venv
backend\venv\Scripts\python.exe -m pip install -r backend\requirements.txt -r backend\requirements-dev.txt
```

Run the local preview with `npm run dev`. This is not the installed app and does not check for remote updates.

### Publishing a JoeRoom update — follow these steps exactly

Use this section only when the source-code change is tested and ready to become an installed Windows update. Committee users do not do these steps. A technical maintainer does them on the development PC, in the private `JoeRoom` source folder.

Do not run `npm run dist` to publish a normal remote update. GitHub Actions builds the installer in the cloud after the version tag is pushed.

#### 1. Choose the new version number

Use a version greater than every version already released or installed on a Surface. Pick one of these patterns:

- **Patch:** `1.0.2` becomes `1.0.3` for a small correction.
- **Minor:** `1.0.3` becomes `1.1.0` for a meaningful new feature that does not break normal use.
- **Major:** `1.1.0` becomes `2.0.0` only for a major change or compatibility break.

In the commands below, replace `<new-version>` with the one version you chose. It may be `1.0.3`, `1.1.0`, `2.0.0`, or a later valid version. Never copy an example version if it is not your intended next version.

#### 2. Open the correct command window

1. On the development PC, close JoeRoom's development preview if it is running.
2. Open **File Explorer** and open the private source folder. Its normal location is `C:\Users\<your Windows user>\Desktop\JoeRoom`.
3. Click the folder path at the top of File Explorer, type `powershell`, then press **Enter**.
4. A blue or black PowerShell window opens. Its prompt must end in `\JoeRoom>`. If it does not, close it and repeat these steps. Do not type release commands into the installed JoeRoom application or on the Surface unless that PC is deliberately your development PC.

#### 3. Check what will be saved to GitHub

Type this and press **Enter**:

```powershell
git status
```

Read the list before doing anything else. It shows changed and untracked files. Stop if you see a database, backup, real spreadsheet, password/token file, or a change you do not recognise. In particular, never add `backend/database/`, `node_modules/`, `dist/`, Gmail/OAuth files, `.env` files, or installer files.

The files you add are different for every update. Add only the files that belong to the change you made. For example, if you intentionally changed a page and one guide, use the actual file names shown by `git status`:

```powershell
git add frontend\src\pages\ExamplePage.js
git add "docs\07 - JoeRoom Complete Guidebook.md"
```

Do not copy those example file names unless you changed those exact files. Never use `git add .`.

Check the selected files again:

```powershell
git status
```

The files under **Changes to be committed** should be only the work you intend to publish. If they are correct, save them with a short explanation:

```powershell
git commit -m "Describe the change clearly"
git push origin main
```

For example, `git commit -m "Add billing report export"` is clear. This first commit saves the feature or correction itself. It is separate from the version commit in the next step.

#### 4. Finalise the in-app What's changed notes

Before creating the version tag, add any staff-visible change to the `unreleased` release-note block in `DEVELOPMENT_HISTORY.md`. Then finalize those notes with the exact version and today's release date:

```powershell
npm run finalize:release-notes -- <new-version> <YYYY-MM-DD>
```

For example, a 1.1.1 release on 28 July 2026 is:

```powershell
npm run finalize:release-notes -- 1.1.1 2026-07-28
```

This locks the wording, version, and date that will appear in the app and regenerates its update-history data. Review and commit the resulting changes before continuing. Do not reuse an existing version number: release a new patch version to correct a published update.

#### 5. Create the release version and matching tag

Only continue when `git status` is clean apart from nothing at all. Type the following, replacing `<new-version>` once:

```powershell
npm version <new-version> -m "Release %s"
```

For example, for a small correction after `1.0.2`, type:

```powershell
npm version 1.0.3 -m "Release %s"
```

`npm version` safely updates the root `package.json` and `package-lock.json`, creates a commit named `Release <new-version>`, and creates the matching tag `v<new-version>`. Do not edit the version files by hand and do not create a second tag manually.

Push the version commit and its generated tag together:

```powershell
git push origin main --follow-tags
```

When it succeeds, the release has started automatically. You do not need to run `npm run dist` locally or upload an installer yourself.

#### 6. Watch the cloud build and confirm the public update

1. In a browser, open the private `AVSQNJoeRoomProject/JoeRoom` repository.
2. Select **Actions**, then select **Publish JoeRoom release**.
3. Open the newest run for `v<new-version>` and wait for a green tick. A red cross means the update is not ready; do not make another version just to retry.
4. Open the public `AVSQNJoeRoomProject/JoeRoom-Releases` repository, then **Releases**.
5. Open the release named with your new version and confirm it contains all three files:
   - `JoeRoom-Setup-<new-version>.exe`
   - `JoeRoom-Setup-<new-version>.exe.blockmap`
   - `latest.yml`

Those three files are one update set. The installer alone is not enough for automatic updates.

#### 7. Install and check the update

For a Surface running an older manual build, the first updater-enabled release may need to be installed manually from the `.exe` once. Do this after taking a backup in **Committee > Settings**. Later releases are received in **Committee > Settings > Software updates > Check for updates**, followed by **Restart to install** when it is safe to restart.

After installation, check **USER SELECTION**, Settings, and one disposable order. The installed app does not need Git, Node.js, npm, the private source repository, or a GitHub token.

#### If publishing fails

1. Do not delete the public release, create a new version, or create/upload files manually in panic.
2. In GitHub **Actions**, open the failed run and copy the last red error text.
3. Check the public release asset list. It is incomplete if `latest.yml` or the matching `.blockmap` is missing.
4. Confirm the private repository still has the `RELEASE_REPO_TOKEN` Actions secret with Contents read/write access only to `JoeRoom-Releases`.
5. Fix the stated problem in the private source repository, push that fix, then use **Run workflow** on `main` only to repair the same incomplete version. Ask for help if the error is unclear.

## Part 5 - Quick troubleshooting

| Problem | Safe first action |
| --- | --- |
| JoeRoom will not open | Restart Windows; do not delete the JoeRoom data folder. |
| Data looks wrong | Stop changes, make a backup, capture a screenshot, ask for help. |
| A person cannot order | Check archive, expiry, blacklist, and Ready to sell stock. |
| Gmail test fails | Check internet, committee address, connected Gmail account, and Google test-user setup. |
| Update does not appear | Confirm the public release includes installer, blockmap, and `latest.yml`; wait for the app's next check or use Check for updates. |
| Git shows unexpected changes | Do not discard them. Save the `git status` output and ask the previous maintainer or a developer. |

## Where to find more detail

- `00 - Committee Handbook.md` - daily committee operation.
- `02 - Installation Guide.md` - installing and moving JoeRoom.
- `04 - Developer Guide.md` - development and release details.
- `05 - Git Guide.md` - safe Git basics.
- `06 - Backup and Restore.md` - recovery and PC transfer.
- `DEVELOPMENT_HISTORY.md` - what changed, why, and what was verified.

Keep this guidebook updated whenever the app, release process, backup process, billing process, or Google/GitHub setup changes.
