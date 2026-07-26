const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const { verifyUpdateRelease } = require("./check-update-release.cjs");

const makeReleaseFolder = (files) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "joeroom-update-release-"));
  files.forEach((file) => fs.writeFileSync(path.join(folder, file), "test"));
  return folder;
};

test("accepts the installer, blockmap, and latest manifest required for a generic update feed", () => {
  const folder = makeReleaseFolder(["latest.yml", "JoeRoom Setup 1.0.2.exe", "JoeRoom Setup 1.0.2.exe.blockmap"]);
  fs.writeFileSync(path.join(folder, "latest.yml"), "path: JoeRoom Setup 1.0.2.exe\n");
  assert.doesNotThrow(() => verifyUpdateRelease(folder));
});

test("rejects an incomplete update feed folder", () => {
  const folder = makeReleaseFolder(["latest.yml", "JoeRoom Setup 1.0.2.exe"]);
  fs.writeFileSync(path.join(folder, "latest.yml"), "path: JoeRoom Setup 1.0.2.exe\n");
  assert.throws(() => verifyUpdateRelease(folder), /blockmap/);
});

test("rejects a manifest that names an installer not present in the update folder", () => {
  const folder = makeReleaseFolder(["latest.yml", "JoeRoom Setup 1.0.2.exe", "JoeRoom Setup 1.0.2.exe.blockmap"]);
  fs.writeFileSync(path.join(folder, "latest.yml"), "path: JoeRoom-Setup-1.0.2.exe\n");
  assert.throws(() => verifyUpdateRelease(folder), /Windows installer/);
});

test("uses the manifest installer when older release files are also present", () => {
  const folder = makeReleaseFolder([
    "latest.yml",
    "JoeRoom-Setup-1.0.1.exe",
    "JoeRoom-Setup-1.0.1.exe.blockmap",
    "JoeRoom-Setup-1.0.2.exe",
    "JoeRoom-Setup-1.0.2.exe.blockmap",
  ]);
  fs.writeFileSync(path.join(folder, "latest.yml"), "path: JoeRoom-Setup-1.0.2.exe\n");
  assert.doesNotThrow(() => verifyUpdateRelease(folder));
});
