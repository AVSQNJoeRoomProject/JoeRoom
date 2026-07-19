const { app, BrowserWindow } = require("electron");
const { spawn } = require("child_process");
const path = require("path");
const http = require("http");

let backendProcess;
let backendStartTimer;
let isQuitting = false;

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

  if (backendProcess && !backendProcess.killed) {
    backendProcess.kill();
  }
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  if (app.isPackaged) {
    win.loadFile(path.join(__dirname, "..", "frontend", "build", "index.html"));
  } else {
    await win.loadURL("http://localhost:3000");
    win.webContents.openDevTools();
  }
}

app.whenReady().then(() => {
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
