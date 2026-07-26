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
| Settings | PIN, email, backups, restore, transfer, rules, and updates. |

Archive rather than delete a person or product with history. A removal is allowed only for unused archived test records.

### Stock

JoeRoom distinguishes **Storage** from **Ready to sell**. Only Ready to sell stock can be ordered. Record a delivery in Storage, then use **Move from storage** after items are physically placed on the shelf or fridge. Record a clear reason for manual stock changes.

### Billing

JoeRoom does not replace Joe Bill Manager. Joe Bill Manager remains the authority for final totals.

1. In Settings, select **Download data backup**.
2. Open **Billing Cycles**, check the displayed period, then freeze the waiting orders.
3. Use the downloaded tick-transfer workbook in the normal Joe Bill Manager process.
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

Gmail alerts are optional. They notify the committee about new cards, feedback, and billing exports.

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
- **Tag:** a version label such as `v1.0.1-beta.5`.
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

### Safe change and release workflow

1. Open PowerShell in the source folder and run `git status`.
2. If unexpected files are listed, stop and understand them before editing.
3. Pull shared work: `git pull`.
4. Make the smallest intended change and update the relevant guide/history entry.
5. Run relevant tests. For normal backend work use `powershell -ExecutionPolicy Bypass -File .\scripts\verify-safe.ps1`. Do not run legacy iteration 4 or 5 tests as a routine check.
6. For a new version, increase the root `package.json` version. Never publish a version lower than an installed Surface version.
7. Review `git status`, then add only intended files: `git add path\to\file`.
8. Commit with a clear message, then push: `git push`.
9. Create and push the matching tag: `git tag v1.0.1-beta.5` then `git push origin v1.0.1-beta.5`.

### Publish a remote update

The private repository contains the **Publish JoeRoom release** workflow.

1. After the version commit and matching tag are pushed, open the private repository on GitHub.
2. Choose **Actions** > **Publish JoeRoom release**.
3. Open the matching run and wait for a green success result. If needed, choose **Run workflow**, leave branch as `main`, and run it.
4. Open the public release repository and confirm the release has exactly these update assets:
   - `JoeRoom-Setup-<version>.exe`
   - `JoeRoom-Setup-<version>.exe.blockmap`
   - `latest.yml`
5. Test the release on a non-critical device before treating it as ready for the Surface.

The workflow builds first, checks all three files, then creates/reuses the public prerelease and uploads the verified files together. Do not manually add a release tag or upload partial update files unless recovering a failed run.

### If publishing fails

1. Do not delete the public release or create a second version in panic.
2. Open the failed Actions job and copy the final red error lines.
3. Check the public release asset list. An update is incomplete if `latest.yml` or the matching `.blockmap` is missing.
4. Confirm the workflow uses the `RELEASE_REPO_TOKEN` secret and that it has Contents read/write access only to `JoeRoom-Releases`.
5. Fix the workflow/source, push the fix, then use **Run workflow** on `main` to repair the same version. The workflow safely replaces matching assets.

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
