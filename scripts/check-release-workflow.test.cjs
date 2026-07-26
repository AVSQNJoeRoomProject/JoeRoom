const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const workflow = fs.readFileSync(
  path.join(__dirname, "..", ".github", "workflows", "publish-release.yml"),
  "utf8",
);

test("publishes a validated release through one GitHub CLI upload path", () => {
  assert.match(workflow, /npm run dist -- --publish never/);
  assert.match(workflow, /npm run check:update-release -- \.\\dist/);
  assert.match(workflow, /gh release create/);
  assert.match(workflow, /gh release upload/);
  assert.match(workflow, /--clobber/);
  assert.doesNotMatch(workflow, /--publish always/);
});
