const fs = require("node:fs");
const path = require("node:path");
const { parseUpdateSource } = require("./prepare-release-notes.cjs");

function checkReleaseNotes(root, version) {
  const expectedVersion = version || process.env.npm_new_version;
  if (!expectedVersion) throw new Error("A release version is required to check finalized update notes.");
  const history = fs.readFileSync(path.join(root, "DEVELOPMENT_HISTORY.md"), "utf8");
  const { source } = parseUpdateSource(history);
  if (source.unreleased.major.length || source.unreleased.minor.length) {
    throw new Error("Unreleased staff notes must be finalized before creating a version tag.");
  }
  if (source.archive[0]?.version !== expectedVersion) {
    throw new Error(`Finalize the staff notes for ${expectedVersion} before running npm version.`);
  }
}

if (require.main === module) {
  checkReleaseNotes(path.resolve(__dirname, ".."), process.argv[2]);
  console.log("Finalized release notes match the next version.");
}

module.exports = { checkReleaseNotes };
