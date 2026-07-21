# JoeRoom Installation and Update Guide

This guide is for installing the JoeRoom beta on a Windows Surface Go 3 or another committee PC. It does not require Python, Node.js, Git, or a project folder.

## Before installing or updating

1. Open the current JoeRoom app.
2. Go to **Committee Login → Settings**.
3. Select **Download data backup** and copy the ZIP somewhere safe.
4. Close JoeRoom.

Do this before every beta update. An update on the same PC should retain the normal app data, but a backup is still the recovery point if anything goes wrong.

## Install a new beta

1. Copy the supplied `JoeRoom Setup ... .exe` file to the PC.
2. Double-click the installer.
3. If Windows asks for confirmation, confirm only when the installer came from the authorised committee source.
4. Choose the installation folder if prompted, then select **Install**.
5. Select **Finish** and open JoeRoom from the shortcut.
6. Confirm the version shown in **Committee Login → Settings → Application Info**.

Do not run `npm`, Python, or any files inside the source-code folders on the Surface Go.

## Update an existing Surface Go

1. Make the backup described above.
2. Close JoeRoom completely.
3. Run the newer installer.
4. Open JoeRoom and check the roster, a menu item, and the Settings version.
5. If Gmail alerts were previously connected, send a test email from Settings after the update.

The installed database is stored separately under `%LOCALAPPDATA%\JoeRoom\database`, so the standard installer update does not replace it. Gmail settings are also outside the installed application.

## Install on a different PC

1. On the old PC, select **Settings → Download PC transfer kit**.
2. Copy the transfer ZIP and the current installer onto a secure USB drive or approved storage.
3. Install JoeRoom on the new PC.
4. Open it once, complete its initial setup if shown, then sign into the committee area.
5. Open **Settings → Restore JoeRoom data**, choose the transfer ZIP, type `RESTORE`, and confirm.
6. Restart JoeRoom when it says to do so.
7. Reconnect Gmail on the new PC if alerts are used. Upload the Google client JSON in Settings and select **Connect Gmail**. Do not transfer the Gmail token file.

## First device setup checklist

- [ ] Committee PIN changed from the initial value and held by authorised committee members.
- [ ] Employee roster checked or imported.
- [ ] Menu items, prices, stock, and reorder levels checked.
- [ ] Warning and blacklist rules agreed and saved.
- [ ] A data backup is stored away from the device.
- [ ] Gmail test email sent, if committee alerts or emailed billing exports are required.

## If installation fails

- Restart the PC and try the installer again.
- Check that the installer was copied completely and comes from the authorised source.
- Keep the data backup safe.
- Send the technical administrator the installer version and a screenshot of the error. Do not delete `%LOCALAPPDATA%\JoeRoom` to “start over” unless the administrator has confirmed that a safe backup exists.
