const fs = require("node:fs");
const path = require("node:path");
const { UPDATE_BLOCK, hasEntries, parseUpdateSource, writeJoeRoomUpdates } = require("./prepare-release-notes.cjs");

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function finalizeReleaseNotes(root, version, releasedOn) {
  if (!VERSION.test(version || "")) throw new Error("Provide the intended release version, for example 1.1.1.");
  if (!DATE.test(releasedOn || "")) throw new Error("Provide the release date as YYYY-MM-DD.");
  const historyPath = path.join(root, "DEVELOPMENT_HISTORY.md");
  const history = fs.readFileSync(historyPath, "utf8");
  const { match, source } = parseUpdateSource(history);
  if (!hasEntries(source.unreleased)) throw new Error("There are no unreleased staff-facing notes to finalize.");
  if (source.archive.some((release) => release.version === version)) throw new Error(`Release notes for ${version} are already finalized.`);
  source.archive.unshift({ version, releasedOn, ...source.unreleased });
  source.unreleased = { major: [], minor: [] };
  const replacement = `<!-- JOE_ROOM_UPDATE_START\n${JSON.stringify(source, null, 2)}\nJOE_ROOM_UPDATE_END -->`;
  fs.writeFileSync(historyPath, history.slice(0, match.index) + replacement + history.slice(match.index + match[0].length));
  writeJoeRoomUpdates(root);
}

if (require.main === module) {
  finalizeReleaseNotes(path.resolve(__dirname, ".."), process.argv[2], process.argv[3]);
  console.log(`Finalized Joe Room Update notes for ${process.argv[2]}.`);
}

module.exports = { finalizeReleaseNotes };
