const test = require("node:test");
const assert = require("node:assert/strict");

const { makeBackendEnvironment } = require("./backend-launch");

test("passes Electron's installed application version to the local backend", () => {
  const environment = makeBackendEnvironment({ PATH: "example" }, "1.0.2");

  assert.deepEqual(environment, {
    PATH: "example",
    JOEROOM_APP_VERSION: "1.0.2",
  });
});
