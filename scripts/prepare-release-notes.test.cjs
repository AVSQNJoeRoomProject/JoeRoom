const assert = require("node:assert/strict");
const test = require("node:test");
const { parseJoeRoomUpdates } = require("./prepare-release-notes.cjs");

test("turns the current update and archived updates into newest-first release data", () => {
  const history = `
<!-- JOE_ROOM_UPDATE_START
{
  "archive": [{
    "version": "Earlier update",
    "releasedOn": "2026-07-22",
    "major": [{ "title": "Easier ordering", "bullets": ["Food and drink categories are easier to reach."] }],
    "minor": []
  }],
  "current": {
    "major": [{ "title": "Beer Shout", "bullets": ["Start a shared, time-limited shout for drinks."] }],
    "minor": [
      { "text": "Clearer prompts help avoid accidental large orders.", "type": "improvement", "origin": "internal" },
      { "text": "Recently used cards no longer disappear from the employee directory.", "type": "bug", "origin": "user", "audience": "staff" },
      { "text": "A development-only layout adjustment.", "type": "improvement", "origin": "internal", "audience": "developer" },
      { "text": "An internal test-only correction.", "type": "bug", "origin": "internal" }
    ]
  }
}
JOE_ROOM_UPDATE_END -->`;

  assert.deepEqual(parseJoeRoomUpdates(history, "1.0.1-beta.3", "2026-07-24"), [
    {
      version: "1.0.1-beta.3",
      releasedOn: "2026-07-24",
      major: [{ title: "Beer Shout", bullets: ["Start a shared, time-limited shout for drinks."] }],
      minor: [
        "Recently used cards no longer disappear from the employee directory.",
      ],
    },
    {
      version: "Earlier update",
      releasedOn: "2026-07-22",
      major: [{ title: "Easier ordering", bullets: ["Food and drink categories are easier to reach."] }],
      minor: [],
    },
  ]);
});

test("rejects an empty current update", () => {
  const history = '<!-- JOE_ROOM_UPDATE_START\n{"archive": [], "current": {"major": [], "minor": []}}\nJOE_ROOM_UPDATE_END -->';
  assert.throws(() => parseJoeRoomUpdates(history, "1.0.1-beta.3", "2026-07-24"), /at least one staff-facing entry/);
});
