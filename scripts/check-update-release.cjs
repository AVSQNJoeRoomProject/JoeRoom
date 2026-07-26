const fs = require("node:fs");
const path = require("node:path");

function verifyUpdateRelease(folder) {
  if (!folder || !fs.statSync(folder).isDirectory()) {
    throw new Error("Provide the local release folder to check.");
  }

  const files = fs.readdirSync(folder);
  if (!files.includes("latest.yml")) {
    throw new Error("The update folder is missing latest.yml.");
  }
  const manifest = fs.readFileSync(path.join(folder, "latest.yml"), "utf8");
  const manifestPath = manifest.match(/^path:\s*(.+)$/m)?.[1]?.trim();
  if (!manifestPath) {
    throw new Error("The update manifest does not name an installer.");
  }
  if (!manifestPath.endsWith(".exe")) {
    throw new Error("The update manifest does not name a Windows installer.");
  }
  if (!files.includes(manifestPath)) {
    throw new Error("The update folder is missing the Windows installer.");
  }
  if (!files.includes(`${manifestPath}.blockmap`)) {
    throw new Error("The update folder is missing the installer blockmap.");
  }
}

if (require.main === module) {
  const folder = process.argv[2] && path.resolve(process.argv[2]);
  verifyUpdateRelease(folder);
  console.log(`Update release folder is complete: ${folder}`);
}

module.exports = { verifyUpdateRelease };
