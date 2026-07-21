# JoeRoom Backup, Restore, and PC Transfer

This is the data-safety guide for committee members. Use the buttons inside JoeRoom rather than copying or replacing database files by hand.

## When to make a backup

Make a backup:

- Before installing any beta update
- Before starting a billing cycle
- Before a large roster/menu import
- After major changes you would not want to repeat
- Before moving to another PC

Keep at least one backup away from the Surface Go, such as on an approved USB drive or secure shared location.

## Create a regular backup

1. Open **Committee Login → Settings**.
2. Find **Data Backup & PC Transfer**.
3. Select **Download data backup**.
4. Choose a clear filename/location when Windows asks.
5. Confirm that a ZIP file was saved.

The ZIP contains the JoeRoom roster, menu, stock, orders, balances, settings, and billing-cycle history.

## Restore a backup

Restore is for recovery after a mistake, a failed PC, or moving data onto a replacement machine. It replaces the current JoeRoom data with the selected backup.

1. Close any other JoeRoom windows.
2. Open **Committee Login → Settings**.
3. Under **Restore JoeRoom data**, choose the backup ZIP or `JoeRoom.db` file.
4. Read the warning carefully.
5. Type `RESTORE` in capital letters.
6. Select **Restore selected data**.
7. Restart JoeRoom when instructed.

JoeRoom validates the file before using it and makes a dated safety copy of the current database. Do not interrupt the app or turn off the PC during restoration.

## Move JoeRoom to a new PC

1. On the existing PC, select **Download PC transfer kit** in Settings.
2. Copy the downloaded transfer ZIP and the matching `JoeRoom Setup ... .exe` installer to a secure transfer location.
3. Install JoeRoom on the new PC and open it once.
4. Open Settings and use **Restore JoeRoom data** with the transfer ZIP.
5. Restart JoeRoom.
6. Check employees, menu items, settings, and the most recent billing cycle.
7. Reconnect Gmail through Settings if email alerts are used.

The Google client JSON can be uploaded again on the new device. Do not copy Gmail token files between PCs.

## Update the same PC

1. Make a regular backup.
2. Close JoeRoom.
3. Run the new installer.
4. Open JoeRoom and check the application version in Settings.
5. Keep the backup until the update has been used successfully.

The installed database normally remains at `%LOCALAPPDATA%\JoeRoom\database\JoeRoom.db`, outside the application installation folder. Do not manually delete this folder; it contains the live data.

## If something goes wrong

- Do not make more changes until you understand the issue.
- Keep the original backup ZIP unchanged.
- Take a screenshot of the full message.
- Tell the technical administrator what happened, what file was selected, and whether the app was restarted.
