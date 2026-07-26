const { EventEmitter } = require("node:events");
const test = require("node:test");
const assert = require("node:assert/strict");

const { createUpdaterService } = require("./updater");

test("configures the public GitHub feed and accepts beta releases", async () => {
  const published = [];
  const autoUpdater = new EventEmitter();
  autoUpdater.setFeedURL = (feed) => {
    assert.deepEqual(feed, { provider: "github", owner: "AVSQNJoeRoomProject", repo: "JoeRoom-Releases", private: false });
  };
  autoUpdater.checkForUpdates = async () => {
    autoUpdater.emit("update-downloaded", { version: "1.0.2" });
  };

  const service = createUpdaterService({
    autoUpdater,
    config: { provider: "github", owner: "AVSQNJoeRoomProject", repo: "JoeRoom-Releases", private: false },
    publishStatus: (status) => published.push(status),
  });

  await service.check();

  assert.equal(service.getStatus().state, "downloaded");
  assert.equal(published.at(-1).version, "1.0.2");
  assert.equal(autoUpdater.allowPrerelease, true);
});

test("installs only after an explicit restart request for a downloaded update", () => {
  const autoUpdater = new EventEmitter();
  autoUpdater.setFeedURL = () => {};
  autoUpdater.quitAndInstall = () => {
    autoUpdater.installCalls = (autoUpdater.installCalls || 0) + 1;
  };

  const service = createUpdaterService({
    autoUpdater,
    config: { provider: "generic", url: "https://updates.example.org/joeroom" },
    publishStatus: () => {},
  });

  assert.equal(service.restartToInstall(), false);
  autoUpdater.emit("update-downloaded", { version: "1.0.2" });
  assert.equal(service.restartToInstall(), true);
  assert.equal(autoUpdater.installCalls, 1);
});

test("does not install when the committee declines the restart confirmation", () => {
  const autoUpdater = new EventEmitter();
  autoUpdater.setFeedURL = () => {};
  autoUpdater.quitAndInstall = () => {
    autoUpdater.installCalls = (autoUpdater.installCalls || 0) + 1;
  };
  const service = createUpdaterService({
    autoUpdater,
    config: { provider: "generic", url: "https://updates.example.org/joeroom" },
    publishStatus: () => {},
    confirmRestart: () => false,
  });

  autoUpdater.emit("update-downloaded", { version: "1.0.2" });

  assert.equal(service.restartToInstall(), false);
  assert.equal(autoUpdater.installCalls, undefined);
});

test("turns updater errors into a plain-language non-blocking status", () => {
  const autoUpdater = new EventEmitter();
  autoUpdater.setFeedURL = () => {};
  const service = createUpdaterService({
    autoUpdater,
    config: { provider: "generic", url: "https://updates.example.org/joeroom" },
    publishStatus: () => {},
  });

  autoUpdater.emit("error", new Error("connect ECONNREFUSED updates.example.org"));

  assert.deepEqual(service.getStatus(), {
    state: "error",
    message: "JoeRoom could not check for updates. You can keep using the app and try again later.",
  });
});

test("checks periodically without creating duplicate timers", () => {
  const autoUpdater = new EventEmitter();
  autoUpdater.setFeedURL = () => {};
  autoUpdater.checkForUpdates = () => {};
  const scheduled = [];
  const service = createUpdaterService({
    autoUpdater,
    config: { provider: "generic", url: "https://updates.example.org/joeroom" },
    publishStatus: () => {},
    setInterval: (callback, interval) => {
      scheduled.push({ callback, interval });
      return "update-timer";
    },
  });

  service.startPeriodicChecks(6 * 60 * 60 * 1000);
  service.startPeriodicChecks(6 * 60 * 60 * 1000);

  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].interval, 6 * 60 * 60 * 1000);
});

test("writes lifecycle logs without exposing the configured update URL", () => {
  const autoUpdater = new EventEmitter();
  autoUpdater.setFeedURL = () => {};
  const messages = [];
  createUpdaterService({
    autoUpdater,
    config: { provider: "generic", url: "https://updates.example.org/private-path" },
    publishStatus: () => {},
    logger: { info: (message) => messages.push(message), warn: (message) => messages.push(message) },
  });

  autoUpdater.emit("checking-for-update");
  autoUpdater.emit("error", new Error("network unavailable"));

  assert.deepEqual(messages, ["Checking for updates.", "Update check failed; JoeRoom will continue normally."]);
});
