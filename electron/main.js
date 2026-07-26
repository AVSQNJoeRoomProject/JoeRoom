const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const { execFileSync, spawn } = require("child_process");
const path = require("path");
const http = require("http");
const { GITHUB_RELEASE_CONFIG } = require("./release-config");
const { createUpdaterService } = require("./updater");
const { makeBackendEnvironment } = require("./backend-launch");
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

let backendProcess;
let backendStartTimer;
let isQuitting = false;
let isStoppingBackend = false;
let mainWindow;
let updateService = {
  getStatus: () => ({ state: "unavailable", message: "Remote updates are available in the installed JoeRoom app." }),
  check: async () => undefined,
  restartToInstall: () => false,
};

function publishUpdateStatus(status) {
  if (!mainWindow?.isDestroyed()) {
    mainWindow.webContents.send("joeroom-updates:status-changed", status);
  }
}

function initialiseRemoteUpdates() {
  if (!app.isPackaged) return;

  const { autoUpdater } = require("electron-updater");
  updateService = createUpdaterService({
    autoUpdater,
    config: GITHUB_RELEASE_CONFIG,
    publishStatus: publishUpdateStatus,
    confirmRestart: () => dialog.showMessageBoxSync(mainWindow, {
      type: "question",
      buttons: ["Restart to install", "Not yet"],
      defaultId: 1,
      cancelId: 1,
      title: "Install JoeRoom update",
      message: "Restart JoeRoom to install the downloaded update?",
      detail: "Finish any order, edit, export, or backup first. JoeRoom will close and reopen after installation.",
    }) === 0,
  });
  setTimeout(() => {
    updateService.check().catch(() => {});
  }, 1_000);
  updateService.startPeriodicChecks(UPDATE_CHECK_INTERVAL_MS);
}

ipcMain.handle("joeroom-updates:status", () => updateService.getStatus());
ipcMain.handle("joeroom-updates:check", () => updateService.check());
ipcMain.handle("joeroom-updates:restart", () => updateService.restartToInstall());

function getBackendPath() {
  if (app.isPackaged) {
    // Path after installation
    return path.join(process.resourcesPath, "backend", "JoeRoomBackend.exe");
  }

  // Path during development
  return path.join(__dirname, "..", "backend", "dist", "JoeRoomBackend.exe");
}

function startBackend() {
  if (app.isPackaged) {
    backendProcess = spawn(getBackendPath(), [], {
      windowsHide: true,
      stdio: "inherit",
      env: makeBackendEnvironment(process.env, app.getVersion()),
    });
  } else {
    const pythonExe = path.join(
      __dirname,
      "..",
      "backend",
      "venv",
      "Scripts",
      "python.exe",
    );

    backendProcess = spawn(
      pythonExe,
      ["-m", "uvicorn", "server:app"],
      {
        cwd: path.join(__dirname, "..", "backend"),
        windowsHide: true,
        stdio: "inherit",
        env: makeBackendEnvironment(process.env, app.getVersion()),
      },
    );
  }

  backendProcess.once("error", (error) => {
    console.error("Failed to start the backend:", error);
    app.quit();
  });
}

function waitForBackend(callback) {
  const tryConnect = () => {
    if (isQuitting) return;

    http
      .get("http://127.0.0.1:8000/docs", (response) => {
        response.resume();
        if (!isQuitting) callback();
      })
      .on("error", () => {
        if (!isQuitting) {
          backendStartTimer = setTimeout(tryConnect, 500);
        }
      });
  };

  tryConnect();
}

function stopBackend() {
  isQuitting = true;
  clearTimeout(backendStartTimer);

  if (!backendProcess?.pid || isStoppingBackend) {
    return;
  }

  isStoppingBackend = true;
  const backendPid = backendProcess.pid;
  backendProcess = undefined;

  if (process.platform === "win32") {
    // Wait for taskkill to finish before Electron exits. An asynchronous
    // taskkill can be terminated with Electron itself, leaving the packaged
    // backend alive and its SQLite database locked.
    try {
      execFileSync(
        "taskkill.exe",
        ["/pid", String(backendPid), "/t", "/f"],
        { windowsHide: true, stdio: "ignore" },
      );
    } catch {
      // The process may already have exited during the close sequence.
    }
  } else {
    process.kill(backendPid, "SIGTERM");
  }
}

function isBackendPortInUse() {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };
    const request = http.get("http://127.0.0.1:8000/docs", (response) => {
      response.resume();
      finish(true);
    });
    request.setTimeout(750, () => {
      request.destroy();
      finish(false);
    });
    request.once("error", () => finish(false));
  });
}

async function createWindow() {
  const isDevelopment = !app.isPackaged;
  mainWindow = new BrowserWindow({
    // A Surface Go 3 is 1920x1280 (3:2). At its normal 150% Windows scale,
    // that is a 1280x853 logical-pixel viewport. Development uses that exact
    // preview size; the installed kiosk remains full-screen on the device.
    width: 1280,
    height: 853,
    useContentSize: isDevelopment,
    minWidth: 1024,
    minHeight: 683,
    fullscreen: app.isPackaged,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && (input.key === "F11" || (input.control && input.shift && input.key.toLowerCase() === "f"))) {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      event.preventDefault();
    }
  });

  // Google sign-in must happen in the user's normal browser. This lets Google
  // redirect safely back to JoeRoom's local backend when authorisation ends.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://accounts.google.com/")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  if (app.isPackaged) {
    await mainWindow.loadFile(path.join(__dirname, "..", "frontend", "build", "index.html"));
  } else {
    await mainWindow.loadURL("http://localhost:3000");
  }

  initialiseRemoteUpdates();
}

app.whenReady().then(async () => {
  if (await isBackendPortInUse()) {
    dialog.showErrorBox(
      "JoeRoom already running",
      "Another app is already using JoeRoom's local backend. Close the other JoeRoom window and try again.",
    );
    app.quit();
    return;
  }
  startBackend();
  waitForBackend(createWindow);
});

app.on("window-all-closed", () => {
  stopBackend();

  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", stopBackend);
