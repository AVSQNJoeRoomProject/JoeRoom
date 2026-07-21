const { app, BrowserWindow, dialog, shell } = require("electron");
const { execFileSync, spawn } = require("child_process");
const path = require("path");
const http = require("http");

let backendProcess;
let backendStartTimer;
let isQuitting = false;
let isStoppingBackend = false;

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
  const win = new BrowserWindow({
    // The Surface Go 3 is the primary kiosk device. Start in a clean,
    // borderless full-screen view but keep it easy to leave with F11.
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 720,
    fullscreen: true,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  win.webContents.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && (input.key === "F11" || (input.control && input.shift && input.key.toLowerCase() === "f"))) {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    }
  });

  // Google sign-in must happen in the user's normal browser. This lets Google
  // redirect safely back to JoeRoom's local backend when authorisation ends.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://accounts.google.com/")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  if (app.isPackaged) {
    win.loadFile(path.join(__dirname, "..", "frontend", "build", "index.html"));
  } else {
    await win.loadURL("http://localhost:3000");
    win.webContents.openDevTools();
  }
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
