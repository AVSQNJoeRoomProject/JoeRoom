# JoeRoom Frontend

This folder contains the React touch-screen interface used by the Electron desktop app.

Committee members do not need to open this folder or run these commands. Use the installed **JoeRoom** app and read the [Committee Handbook](../docs/00%20-%20Committee%20Handbook.md).

## Technical administrator commands

From this `frontend` folder:

```powershell
npm install
npm start
```

This starts the frontend for source-code development. The desktop development app is normally started from the repository root with `npm run dev`.

To create the production frontend files only:

```powershell
npm run build
```

The complete Windows installer is built from the repository root with `npm run dist`; see the [Technical Administrator Guide](../docs/04%20-%20Developer%20Guide.md) first.
