# Remote Surface updates design

## Purpose

Allow the installed Surface Go to download approved JoeRoom releases from a
public HTTPS update feed without exposing the local database, credentials, or
the development checkout.

## Decisions already made

- Use Electron's NSIS-compatible `electron-updater` with its generic provider.
- Publish only release artefacts publicly; keep the source repository and all
  JoeRoom data private.
- Store the public feed URL in a device-local configuration file, not source,
  Git, or the SQLite database.
- Never run update checks in development mode.

## Runtime design

At packaged-app startup Electron reads `%LOCALAPPDATA%\\JoeRoom\\update-config.json`.
The file must contain a secret-free HTTPS generic-provider URL. Invalid,
credential-bearing, HTTP, query-string, and fragment URLs disable remote
updates safely and do not prevent JoeRoom from starting.

The main process owns the updater. It performs one check after the main window
is ready and can perform another when explicitly asked by a committee member.
It sends a small status model
to the renderer through a narrow preload bridge: unavailable, checking,
available, downloading, downloaded, up-to-date, or error. Network and feed
errors stay non-blocking and expose a plain-language message only.

The Committee Settings screen renders that status and offers Check for updates.
Once a release has downloaded, it offers Restart to install. Restart is always
an explicit committee action; the updater never restarts or changes an order,
billing cycle, backup, or database by itself.

## Release process

The release maintainer builds and tests an NSIS installer, then uploads the
installer, blockmap, and `latest.yml` files produced by electron-builder to the
configured public HTTPS folder. The installed Surface compares its packaged
version with that feed. The release guide will document a backup before rollout,
the required files, and a post-install smoke test.

## Safety boundaries

- Normal source work never reads or writes the installed committee database.
- A normal update relies on the existing Local AppData database location and
  does not package or overwrite it.
- No access token, password, or private URL is embedded in the app.
- A remote release must be a tested, version-incremented NSIS build; packaging
  and installed-device smoke testing remain release steps.

## Validation

Node tests cover feed validation and updater status transitions. React tests
cover unavailable, checking, downloadable, downloaded, and error states.
The safe backend verification remains unchanged; the frontend build and a
packaged installer check validate the desktop artefacts before release.
