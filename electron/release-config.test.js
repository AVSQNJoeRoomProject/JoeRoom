const test = require("node:test");
const assert = require("node:assert/strict");

const { GITHUB_RELEASE_CONFIG } = require("./release-config");

test("uses the public compiled-release repository without a token", () => {
  assert.deepEqual(GITHUB_RELEASE_CONFIG, {
    provider: "github",
    owner: "AVSQNJoeRoomProject",
    repo: "JoeRoom-Releases",
    private: false,
  });
  assert.equal(JSON.stringify(GITHUB_RELEASE_CONFIG).toLowerCase().includes("token"), false);
});
