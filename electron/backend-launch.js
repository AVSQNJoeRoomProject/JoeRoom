function makeBackendEnvironment(baseEnvironment, applicationVersion) {
  return {
    ...baseEnvironment,
    JOEROOM_APP_VERSION: applicationVersion,
  };
}

module.exports = { makeBackendEnvironment };
