const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { checkReleaseNotes } = require("./check-release-notes.cjs");
const { finalizeReleaseNotes } = require("./finalize-release-notes.cjs");
const { parseJoeRoomUpdates } = require("./prepare-release-notes.cjs");

const history = (source) => `<!-- JOE_ROOM_UPDATE_START\n${JSON.stringify(source, null, 2)}\nJOE_ROOM_UPDATE_END -->`;
const entry = { title: "Accurate history", bullets: ["The release history is correct."] };

test("renders finalized releases and leaves drafts out of the app history", () => {
  const source = {
    archive: [
      { version: "1.1.0", releasedOn: "2026-07-28", major: [entry], minor: [] },
      { version: "Earlier updates", releasedOn: "2026-07-22", legacy: true, major: [entry], minor: [] },
    ],
    unreleased: { major: [entry], minor: [] },
  };
  assert.deepEqual(parseJoeRoomUpdates(history(source)), [
    { version: "1.1.0", releasedOn: "2026-07-28", major: [entry], minor: [] },
    { version: "Earlier updates", releasedOn: "2026-07-22", major: [entry], minor: [] },
  ]);
});

test("rejects the unsafe legacy current release block", () => {
  assert.throws(() => parseJoeRoomUpdates(history({ archive: [], current: { major: [entry], minor: [] } })), /archive plus an unreleased block/);
});

test("keeps unreleased staff notes short and grouped", () => {
  const note = (text) => ({ text, type: "improvement", origin: "user", audience: "staff" });
  assert.throws(() => parseJoeRoomUpdates(history({
    archive: [],
    unreleased: { major: [], minor: [note("x".repeat(161))] },
  })), /160 characters/);
  assert.throws(() => parseJoeRoomUpdates(history({
    archive: [],
    unreleased: { major: [], minor: Array.from({ length: 6 }, () => note("Short update.")) },
  })), /no more than 5 visible notes/);
  assert.throws(() => parseJoeRoomUpdates(history({
    archive: [],
    unreleased: { major: [{ title: "Too many bullets", bullets: ["One.", "Two.", "Three.", "Four."] }], minor: [] },
  })), /no more than three short bullets/);
});

test("finalizing notes stamps the requested version and lets the release gate pass", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "joeroom-notes-"));
  try {
    fs.mkdirSync(path.join(root, "frontend", "src", "data"), { recursive: true });
    fs.writeFileSync(path.join(root, "DEVELOPMENT_HISTORY.md"), history({
      archive: [{ version: "1.1.0", releasedOn: "2026-07-28", major: [entry], minor: [] }],
      unreleased: { major: [{ title: "Correction", bullets: ["This is a new correction."] }], minor: [] },
    }));
    finalizeReleaseNotes(root, "1.1.1", "2026-07-29");
    checkReleaseNotes(root, "1.1.1");
    const finalized = fs.readFileSync(path.join(root, "DEVELOPMENT_HISTORY.md"), "utf8");
    assert.match(finalized, /"version": "1.1.1"/);
    assert.match(finalized, /"unreleased": \{\s*"major": \[\]/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("release gate blocks a mismatched version", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "joeroom-notes-"));
  try {
    fs.writeFileSync(path.join(root, "DEVELOPMENT_HISTORY.md"), history({
      archive: [{ version: "1.1.0", releasedOn: "2026-07-28", major: [entry], minor: [] }],
      unreleased: { major: [], minor: [] },
    }));
    assert.throws(() => checkReleaseNotes(root, "1.1.1"), /Finalize the staff notes/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
