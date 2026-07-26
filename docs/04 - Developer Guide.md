# JoeRoom Technical Administrator Guide

This guide is only for the person maintaining the JoeRoom source code and creating installers. Committee members should use the installed app and the [Committee Handbook](00%20-%20Committee%20Handbook.md), not these commands.

For a newcomer-friendly overview of both committee operation and technical maintenance, start with the [Complete Guidebook](07%20-%20JoeRoom%20Complete%20Guidebook.md). The matching Word and PDF copies are kept beside it for offline handover.

## What this project contains

| Folder/file | Purpose |
| --- | --- |
| `frontend/` | React user interface and touch-screen styling. |
| `backend/` | FastAPI server, SQLite database models, imports, exports, backups, and Gmail integration. |
| `electron/` | Desktop window and packaged-app startup logic. |
| `docs/` | Committee and technical instructions. |
| `package.json` | Root commands, installer settings, and release version. |
| `backend/database/` | Development-only local SQLite data. It must not be committed. |

## Development workstation prerequisites

- Windows
- Git
- Node.js and npm
- Python 3.13 or compatible version used by the project

## First source-code setup

From the project root in PowerShell:

```powershell
npm install
cd frontend
npm install
cd ..
py -3.13 -m venv backend\venv
backend\venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

If `py -3.13` is unavailable, use the installed Python launcher/version approved for the project. Do not create a virtual environment inside the installed JoeRoom application folder.

## Run the development app

From the project root:

```powershell
npm run dev
```

This starts the React development server, Electron desktop window, and local FastAPI backend. The backend listens only on `127.0.0.1:8000`. Development mode uses `backend\database\JoeRoom.db`; this is separate from the installed app’s database.

Stop development mode with `Ctrl+C` in the terminal that started it.

Development mode opens a 1280 by 853, 3:2 preview window, matching a Surface
Go 3's normal 150% Windows-scale viewport. The installed app remains
full-screen on the Surface.

## Joe Room Update notes

During development, record each staff-visible feature, UI/UX improvement, or
meaningful behaviour change in the `Joe Room Update — Unreleased` block near
the top of `DEVELOPMENT_HISTORY.md`. Use the `major` list for a notable new
workflow and the `minor` list for short visible improvements. Do not include
internal debugging, test work, refactoring, or invisible fixes. Include a bug
fix only when it was reported by a user and changes what staff experience.
For each minor entry, record its `type` as `improvement` or `bug` and its
`origin` as `user` or `internal`; internal bug fixes are excluded from the
staff update automatically. Add `audience: "staff"` only when a person using
JoeRoom needs to know the outcome. Keep technical, layout-tuning, build, and
development-preview details in the development history only.

`npm run dev` and `npm run dist` prepare the update screen from that block.
Before a release, check that the root `package.json` version and the update
wording are suitable for staff. The app keeps the current update and up to two
earlier updates.

## Tests and quick checks

Run focused backend tests from the `backend` folder:

```powershell
venv\Scripts\python.exe -m pytest tests\test_billing_cycles.py tests\test_qol_updates.py -n 0
```

Run the complete test suite only after checking the project test requirements, because some legacy tests expect extra environment configuration. Check the development app manually on a Surface Go-sized display after changes to ordering, login, or Settings.

## Create a beta installer

Before building:

1. Confirm the working tree contains only intended changes.
2. Update the version in the root `package.json` when making a new beta.
3. Run the relevant tests.
4. Make a backup from the installed test device before installing a new build.

Then run from the project root:

```powershell
npm run dist
```

This builds the FastAPI executable, production frontend, and Windows NSIS installer. The installer output is written to the root `dist` folder. Install and test the resulting installer on a test device before distributing it.

Do not run `npm run dist` while another person is using the same source checkout for active work.

## Remote Surface updates through GitHub Releases

For a beginner-friendly, click-by-click publishing procedure, use **Part 4: Technical maintainer handbook** in `docs/07 - JoeRoom Complete Guidebook.md`. That is the primary release procedure; this section records the technical behaviour behind it.

The packaged app checks the public `AVSQNJoeRoomProject/JoeRoom-Releases`
repository directly. The private `JoeRoom` source repository and its GitHub
Actions secret remain separate. The installed Surface contains no GitHub token,
Node.js, npm, Git, or source checkout requirement.

For each release:

1. Increment the root `package.json` version and commit it. The first
   updater-enabled version is `1.0.1-beta.4`; do not publish a lower version.
2. Push an exactly matching tag such as `v1.0.1-beta.4` to the private source
   repository, or start **Publish JoeRoom release** manually in GitHub Actions.
3. The workflow builds the NSIS installer without publishing, verifies its
   `latest.yml` and `.blockmap`, then creates or reuses the matching public
   prerelease and uploads the three verified files. It uses
   `RELEASE_REPO_TOKEN` only for that GitHub Actions publishing step; do not
   create the public-repository tag or release manually.
4. Back up the Surface through Settings before rollout. Install beta.4 manually
   once; it is the bridge from the old manual installer to automatic updates.
5. Later releases: in Committee Settings choose **Check for updates**, then
   **Restart to install** after the download completes.
6. After installation, smoke-test employee selection, a disposable order, and
   Settings. Do not treat a build as proof that an installed update preserved
   real data.

The app never checks for remote updates in development mode. It does not
restart automatically; a committee member must explicitly select the restart
button after a download completes. The installed app checks once after startup
and then every six hours while it is running. If a release includes a database
schema change, JoeRoom first creates a timestamped SQLite snapshot in its local
`backups` folder before applying its additive compatibility migration.
Before installation, JoeRoom displays a native confirmation that reminds the
committee to finish any order, edit, export, or backup; choosing **Not yet**
leaves the downloaded update ready to install later.

## Installed-app data locations

| Item | Installed-app location |
| --- | --- |
| Live SQLite database | `%LOCALAPPDATA%\JoeRoom\database\JoeRoom.db` |
| Gmail OAuth client configuration | `%LOCALAPPDATA%\JoeRoom\gmail-oauth-client.json` |
| Gmail OAuth token | `%LOCALAPPDATA%\JoeRoom\gmail-oauth-token.json` |

The installer deliberately does not overwrite these files. Use the in-app backup/restore process rather than manually replacing the live database.

## Gmail alert maintenance

JoeRoom sends card alerts through Gmail API over HTTPS. It does not need a Gmail app password when Gmail API is connected.

- The source template is `backend/gmail-oauth-client.example.json`; it contains no real credentials.
- Never commit a downloaded Google client JSON, OAuth token, `.env`, or password.
- Use the JoeRoom Settings page to upload a client JSON and authorise the Gmail sender account.
- A Google OAuth project in Testing mode expires the Gmail refresh connection after seven days. The app’s **Reconnect Gmail** button allows the authorised sender to reconnect.
- For a new PC, upload the client JSON again and reconnect Gmail. Never copy a token between PCs.

## Source hygiene

- Keep user-facing documentation in `docs/` and update it whenever a workflow changes.
- Never commit `node_modules`, `venv`, build output, local databases, backups, OAuth files, or `.env` files.
- Prefer archive/restore application features over deleting real records. Permanent removal is deliberately limited to archived employees with no balance, order, or billing history, and archived menu items with no order or stock history.
- Before pushing, run `git status` and review every file listed.
- Use a clear commit message and do not use `git push --force` on the shared branch.

## Release handover checklist

- [ ] Installer builds successfully.
- [ ] Installer has been tested on a clean/non-development PC.
- [ ] Existing-device update preserves data.
- [ ] Backup, restore, and PC-transfer instructions are current.
- [ ] Surface Go login and ordering screens fit without scrolling.
- [ ] Gmail connection/test email has been checked when alerts are part of the release.
- [ ] Version and committee documentation match the delivered beta.
