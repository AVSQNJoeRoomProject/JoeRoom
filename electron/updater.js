const UPDATE_ERROR_MESSAGE = "JoeRoom could not check for updates. You can keep using the app and try again later.";

function createUpdaterService({ autoUpdater, config, publishStatus, setInterval: scheduleInterval = setInterval, logger = console, confirmRestart = () => true }) {
  let status = { state: "idle", message: "JoeRoom is ready to check for updates." };
  let periodicCheckTimer;

  const setStatus = (nextStatus) => {
    status = nextStatus;
    publishStatus(status);
  };

  autoUpdater.setFeedURL(config);
  autoUpdater.autoDownload = true;
  if (config.provider === "github") autoUpdater.allowPrerelease = true;

  autoUpdater.on("checking-for-update", () => {
    logger.info("Checking for updates.");
    setStatus({ state: "checking", message: "Checking for a JoeRoom update…" });
  });
  autoUpdater.on("update-available", (info) => {
    logger.info("Update available; downloading in the background.");
    setStatus({ state: "available", version: info.version, message: `JoeRoom ${info.version} is downloading in the background.` });
  });
  autoUpdater.on("download-progress", (progress) => {
    setStatus({
      state: "downloading",
      version: progress.version,
      percent: Math.round(progress.percent),
      message: `Downloading the JoeRoom update (${Math.round(progress.percent)}%).`,
    });
  });
  autoUpdater.on("update-downloaded", (info) => {
    logger.info("Update downloaded and ready for an explicit restart.");
    setStatus({ state: "downloaded", version: info.version, message: `JoeRoom ${info.version} is ready to install.` });
  });
  autoUpdater.on("update-not-available", () => {
    logger.info("JoeRoom is up to date.");
    setStatus({ state: "up-to-date", message: "JoeRoom is up to date." });
  });
  autoUpdater.on("error", () => {
    logger.warn("Update check failed; JoeRoom will continue normally.");
    setStatus({ state: "error", message: UPDATE_ERROR_MESSAGE });
  });

  return {
    getStatus: () => status,
    check: () => autoUpdater.checkForUpdates(),
    startPeriodicChecks: (interval) => {
      if (periodicCheckTimer) return;
      periodicCheckTimer = scheduleInterval(() => {
        autoUpdater.checkForUpdates().catch(() => {});
      }, interval);
    },
    restartToInstall: () => {
      if (status.state !== "downloaded") return false;
      if (!confirmRestart()) return false;
      autoUpdater.quitAndInstall();
      return true;
    },
  };
}

module.exports = { createUpdaterService };
