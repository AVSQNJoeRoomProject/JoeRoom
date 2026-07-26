# Remote Surface Updates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the installed Surface check, download, and explicitly install approved public HTTPS JoeRoom releases without touching committee data.

**Architecture:** A main-process updater service validates a device-local generic feed URL and owns `electron-updater`. It sends a small status model through `preload.js` to a Committee Settings card; the renderer has no Node access and can only request a check or a restart-to-install.

**Tech Stack:** Electron 43, electron-updater 6, Node test runner, React 18/Jest, Tailwind, electron-builder NSIS.

## Global Constraints

- Remote updates run only when `app.isPackaged` is true.
- Feed configuration is `%LOCALAPPDATA%\\JoeRoom\\update-config.json`, never Git, the bundled application, or SQLite.
- Accept only secret-free HTTPS generic-provider URLs; reject credentials, query strings, fragments, and HTTP.
- Downloading is background-only; installation requires an explicit Committee restart action.
- Do not read, copy, modify, or stage `%LOCALAPPDATA%\\JoeRoom\\database\\JoeRoom.db`.
- Do not run packaging or installed-app testing unless requested as a release step.

---

### Task 1: Validate device-local feed configuration

**Files:**
- Modify: `electron/update-config.js`
- Modify: `electron/update-config.test.js`
- Create: `electron/update-config-path.js`
- Create: `electron/update-config-path.test.js`

**Interfaces:**
- Consumes: raw JSON text and Electron's `app.getPath("userData")` value.
- Produces: `parseUpdateConfig(raw): { provider: "generic", url: string } | null` and `getUpdateConfigPath(userDataPath): string`.

- [ ] **Step 1: Write the failing path test**

```javascript
const { getUpdateConfigPath } = require("./update-config-path");
assert.equal(
  getUpdateConfigPath("C:\\Users\\surface\\AppData\\Local\\JoeRoom"),
  "C:\\Users\\surface\\AppData\\Local\\JoeRoom\\update-config.json",
);
```

- [ ] **Step 2: Verify RED**

Run: `node --test electron/update-config-path.test.js`

Expected: FAIL because `update-config-path` does not exist.

- [ ] **Step 3: Implement the smallest path helper**

```javascript
const path = require("node:path");
const getUpdateConfigPath = (userDataPath) => path.join(userDataPath, "update-config.json");
module.exports = { getUpdateConfigPath };
```

- [ ] **Step 4: Extend the existing feed tests**

Add `https://updates.example.org/joeroom?token=x` and
`https://updates.example.org/joeroom#latest` to the rejected inputs.

- [ ] **Step 5: Verify GREEN**

Run: `node --test electron/update-config.test.js electron/update-config-path.test.js`

Expected: all tests pass.

### Task 2: Main-process updater service and IPC

**Files:**
- Create: `electron/updater.js`
- Create: `electron/updater.test.js`
- Modify: `electron/main.js`
- Modify: `electron/preload.js`

**Interfaces:**
- Consumes: `autoUpdater`, validated `{ provider, url }`, and a `BrowserWindow`.
- Produces: `createUpdaterService({ autoUpdater, config, publishStatus }): { getStatus, check, restartToInstall }`.
- Renderer channel names: `joeroom-updates:status`, `joeroom-updates:check`, `joeroom-updates:restart`, and `joeroom-updates:status-changed`.

- [ ] **Step 1: Write failing updater-service tests**

```javascript
test("configures the generic feed and publishes a downloaded state", async () => {
  const published = [];
  const autoUpdater = new EventEmitter();
  autoUpdater.setFeedURL = (feed) => assert.deepEqual(feed, { provider: "generic", url: "https://updates.example.org/joeroom" });
  autoUpdater.checkForUpdates = async () => autoUpdater.emit("update-downloaded", { version: "1.0.2" });
  const service = createUpdaterService({ autoUpdater, config: { provider: "generic", url: "https://updates.example.org/joeroom" }, publishStatus: (status) => published.push(status) });
  await service.check();
  assert.equal(service.getStatus().state, "downloaded");
  assert.equal(published.at(-1).version, "1.0.2");
});
```

- [ ] **Step 2: Verify RED**

Run: `node --test electron/updater.test.js`

Expected: FAIL because `createUpdaterService` does not exist.

- [ ] **Step 3: Implement a status-only updater service**

Implement listeners for `checking-for-update`, `update-available`,
`download-progress`, `update-downloaded`, `update-not-available`, and `error`.
Use a serialisable status object with `state`, optional `version`, optional
`percent`, and a fixed plain-language `message`. Call `quitAndInstall()` only
from `restartToInstall()` while status is `downloaded`.

- [ ] **Step 4: Wire packaged Electron only**

In `main.js`, after the window is created, read the local configuration,
initialise the service only when `app.isPackaged`, register the three IPC
handlers, and publish every status change to the active window. Missing or
invalid configuration must expose `unavailable` rather than throwing. Add the
existing `preload.js` bridge to BrowserWindow `webPreferences`.

- [ ] **Step 5: Verify GREEN**

Run: `node --test electron/update-config.test.js electron/update-config-path.test.js electron/updater.test.js`

Expected: all tests pass and development Electron has no updater initialisation.

### Task 3: Committee update card

**Files:**
- Create: `frontend/src/components/RemoteUpdateCard.jsx`
- Create: `frontend/src/components/RemoteUpdateCard.test.js`
- Modify: `frontend/src/pages/Settings.js`

**Interfaces:**
- Consumes: `window.joeRoomUpdates` only when Electron exposes it.
- Produces: a Committee-only card with status text, Check for updates, and Restart to install when `state === "downloaded"`.

- [ ] **Step 1: Write failing renderer tests**

```javascript
it("offers a restart only after a release has downloaded", () => {
  window.joeRoomUpdates = { getStatus: jest.fn().mockResolvedValue({ state: "downloaded", version: "1.0.2", message: "JoeRoom 1.0.2 is ready." }), check: jest.fn(), restartToInstall: jest.fn(), onStatus: jest.fn(() => () => {}) };
  const { getByRole } = render(<RemoteUpdateCard />);
  expect(getByRole("button", { name: "Restart to install" })).toBeTruthy();
});
```

- [ ] **Step 2: Verify RED**

Run from `frontend/`: `npm test -- --watchAll=false RemoteUpdateCard.test.js`

Expected: FAIL because the component does not exist.

- [ ] **Step 3: Implement only the status card**

Render a clear unavailable message if the bridge is absent, disable Check while
checking/downloading, show percentage while downloading, subscribe once on
mount, and unsubscribe on unmount. Do not expose update URL, internal errors,
or technical feed details.

- [ ] **Step 4: Add the card to Settings**

Place a new `Software updates` section near backup/maintenance controls. It
must not fetch a backend endpoint and must not interfere with Settings save
operations.

- [ ] **Step 5: Verify GREEN**

Run from `frontend/`: `npm test -- --watchAll=false RemoteUpdateCard.test.js`

Expected: tests cover unavailable, checking, downloading, downloaded, and
plain-language error states.

### Task 4: Publish instructions and release configuration

**Files:**
- Modify: `package.json`
- Modify: `docs/04 - Developer Guide.md`
- Modify: `DEVELOPMENT_HISTORY.md`

**Interfaces:**
- Consumes: electron-builder's NSIS output for a versioned package.
- Produces: a generic-provider-compatible release folder containing the NSIS
  installer, its `.blockmap`, and `latest.yml`.

- [ ] **Step 1: Write a release-artifact check**

Add `scripts/check-update-release.cjs` and a Node test that creates a temporary
folder with `latest.yml`, one `.exe`, and matching `.exe.blockmap`; assert the
check accepts that set and rejects a folder without `latest.yml` or blockmap.

- [ ] **Step 2: Verify RED**

Run: `node --test scripts/check-update-release.test.cjs`

Expected: FAIL because the release-artifact checker does not exist.

- [ ] **Step 3: Implement the local checker and npm script**

Add `check:update-release` to `package.json`. It validates a supplied local
directory only; it never uploads, downloads, or accesses live data.

- [ ] **Step 4: Document the public publish sequence**

Document: increment version, run focused checks, build a release, run the
artifact checker, upload exactly the installer/blockmap/latest.yml trio to the
configured HTTPS folder, back up the Surface, use Committee Check for updates,
and smoke-test login/order/Settings after installation.

- [ ] **Step 5: Verify GREEN**

Run: `node --test scripts/check-update-release.test.cjs && npm run check:update-release -- .\\path-to-release-folder`

Expected: checker passes only a complete local electron-builder update folder.

### Task 5: Safety verification and handover

**Files:**
- Modify: `DEVELOPMENT_HISTORY.md`

- [ ] **Step 1: Run updater tests**

Run: `node --test electron/update-config.test.js electron/update-config-path.test.js electron/updater.test.js scripts/check-update-release.test.cjs`

- [ ] **Step 2: Run safe backend verification**

Run: `powershell -ExecutionPolicy Bypass -File .\\scripts\\verify-safe.ps1`

- [ ] **Step 3: Build the frontend**

Run from `frontend/`: `npm run build`

- [ ] **Step 4: Inspect source safety**

Run: `git diff --check` and `git status --short`.

Confirm no database, backup, OAuth, workbook, generated build, or installer is staged.

- [ ] **Step 5: Record only completed verification**

Add a development-history entry explaining the device-local public feed,
explicit restart rule, and commands that actually passed. State separately that
packaging, public-host upload, and installed-Surface smoke testing remain
release steps unless they were performed.
