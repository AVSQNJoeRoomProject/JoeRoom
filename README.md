# JoeRoom

JoeRoom is a **local-first** Windows touch-screen point-of-sale app for the Joe Room. It is not completely offline: normal ordering, balances, stock, reports, and billing records run on the device without internet, while Gmail alerts and downloading/installing updates require an internet connection.

## Start here

Most committee members should read [Committee Handbook](docs/00%20-%20Committee%20Handbook.md). It explains every normal task using the names of the buttons in the app.

| If you need to… | Read this |
| --- | --- |
| Use the app day to day | [Quick Start](docs/01%20-%20Quick%20Start%20Guide.md) |
| Install or update the beta on a Surface Go 3 | [Installation Guide](docs/02%20-%20Installation%20Guide.md) |
| Manage people, stock, menu items, billing, and reports | [Committee User Guide](docs/03%20-%20Committee%20User%20Guide.md) |
| Back up, restore, or move to another computer | [Backup and PC Transfer](docs/06%20-%20Backup%20and%20Restore.md) |
| Set up Gmail card alerts | [Committee Handbook – Gmail alerts](docs/00%20-%20Committee%20Handbook.md#gmail-alerts-optional) |
| Maintain the source code or build a new installer | [Technical Administrator Guide](docs/04%20-%20Developer%20Guide.md) |

## What committee members need to know

- Start the installed app from the **JoeRoom** desktop or Start Menu shortcut. There is no command line to run.
- JoeRoom starts in full screen on the Surface Go 3. Press **F11** or **Ctrl+Shift+F** to leave or return to full screen.
- Close the app normally when finished. It saves its data locally as you work.
- Before any update or PC move, use **Settings → Download data backup**. Keep the ZIP on a USB drive or approved secure storage.
- The committee PIN protects committee functions. Change the default PIN during the first setup and share it only with authorised committee members.

## Features

- Fast employee ordering, menu search, sorting, cart, stock checks, and balance tracking
- Self-added visitor or ongoing employee cards, with optional committee email alerts
- Billing exports that download locally and email the tick-transfer workbook and aggregate Sales Analysis PDF together when Gmail is connected
- Employee feedback button for suggestions, improvements, and bug reports sent directly to the committee
- Employee roster management, CSV import, and Joe Bill Manager workbook import
- Menu, inventory, shopping-list, and low-stock management
- Warning and automatic blacklist rules, with committee override
- Billing-cycle export, permanent frozen transfer copies, final-workbook import, and reports
- Safe in-app data backup, restore, and PC transfer kit

## Data and security

The installed app stores its database at `%LOCALAPPDATA%\JoeRoom\database\JoeRoom.db`. Gmail connection files, if used, are stored at `%LOCALAPPDATA%\JoeRoom`.

Do not put database files, `.env` files, Gmail OAuth client JSON files, Gmail tokens, PINs, or passwords into GitHub. The repository’s `.gitignore` excludes the common secret files, but always check before committing.

## For the technical administrator only

Committee members do **not** need Git, Node.js, Python, or this source folder to use the installed app. The source and build instructions are kept in [Technical Administrator Guide](docs/04%20-%20Developer%20Guide.md).

To build a new installer from a tested copy of this project:

```powershell
npm run dist
```

The installer is created in the project `dist` folder. Do this only after making a backup and completing testing.

## Current release

The package version is defined in `package.json`. The current source is `1.0.1-beta.3`.
