# JoeRoom Manager Guide

This is the plain-language guide for JoeRoom committee members. You can use the installed app without Git, Python, Node.js, or any coding knowledge.

For the shorter day-to-day checklist, see [docs/01 - Quick Start Guide.md](docs/01%20-%20Quick%20Start%20Guide.md). For the full handbook, see [docs/00 - Committee Handbook.md](docs/00%20-%20Committee%20Handbook.md).

## Starting and closing JoeRoom

1. On the Surface Go, tap **JoeRoom** from the desktop or Start Menu.
2. Wait for the employee-selection screen. The first start after an update can take a little longer.
3. JoeRoom opens full screen. Press **F11** or **Ctrl+Shift+F** if you need to toggle full screen.
4. At the end of the day, close the JoeRoom window normally. Your changes are saved automatically.

If JoeRoom says another instance is already running, close the other JoeRoom window and try again. Do not open two copies at once.

## Employee ordering

1. An employee taps their card/name, or uses search to find it.
2. A new person taps **New here? Add your card** and chooses either:
   - **Temporary visitor card** — available until the end of the day; or
   - **Ongoing roster card** — remains available until the committee archives it.
3. The employee uses **Browse**, search, or sort to find menu items, taps **Add**, reviews **Cart**, then submits the order.
4. JoeRoom deducts stock, adds the purchase to the employee balance, and records it for billing.

Employees can also select **Share feedback** from the employee screen to send a suggestion, improvement idea, or problem report to the committee. Feedback is only confirmed once the email has been accepted for sending.

The ordering session returns to the employee screen after 60 seconds of inactivity. This protects the next person from accidentally ordering on someone else’s card.

## Committee functions

1. From the employee screen, tap **Committee Login**.
2. Enter the committee PIN.
3. Use the Committee Dashboard tiles:
   - **Employee Management** — roster, balances, imports, archive/restore cards, and blacklist actions.
   - **Menu Management** — create, edit, archive, or restore products and prices.
   - **Inventory** — adjust stock, review low stock, and create the shopping list.
   - **Billing Cycles** — create the Joe Bill Manager transfer and import final totals.
   - **Sales Reports** and **Inventory Reports** — view/export operational information.
   - **Settings** — PIN, warning/blacklist rules, backups, restoration, PC transfer, and optional Gmail alerts.

## Blacklist rules

JoeRoom warns an employee when their balance has been above the warning amount for the warning number of days. It automatically blacklists an employee only when their balance has been above the higher blacklist amount for the blacklist number of days.

Blacklisted employees cannot place orders. After a payment is processed, go to **Employee Management**, open the employee’s card, and select **Clear blacklist**. A committee member may also manually blacklist a card when required.

## Billing-cycle workflow

1. Before starting, make a **Settings → Download data backup**.
2. Open **Billing Cycles**. The billing period defaults from the last freeze date to today; edit the dates if the committee needs a different period label.
3. Freeze the waiting orders. JoeRoom downloads the tick-transfer workbook and, when Gmail is connected, emails that workbook together with the aggregate Sales Analysis PDF for the selected period to the saved committee address.
4. Copy the tick columns into the current Joe Bill Manager workbook and run the normal billing process.
5. Save the completed Master workbook.
6. Return to the same billing cycle in JoeRoom, upload the completed workbook, check the preview, then apply the final totals.

All orders waiting when the cycle is frozen are included, even if the displayed period dates are edited. Orders placed after freezing are kept for the next cycle. JoeRoom retains the frozen transfer and final-workbook copies with the cycle history.

## Backup, restore, and updates

- Use **Settings → Download data backup** before an update and at least once per billing cycle.
- To move PCs, use **Download PC transfer kit**, copy its ZIP and the JoeRoom installer to the new PC, install JoeRoom, then use **Restore JoeRoom data**.
- Installing a newer beta on the same PC keeps the installed app data because it is stored under `%LOCALAPPDATA%\JoeRoom` rather than in the program folder.
- Never replace database files manually while JoeRoom is open. Use the in-app restore process.

## Gmail alerts (optional)

New self-added cards, employee feedback, and billing exports (the tick-transfer workbook plus aggregate Sales Analysis PDF) can email the committee. In **Settings**, save the committee address, then use **Connect Gmail securely**. This uses HTTPS instead of blocked SMTP port 587.

The Google Cloud setup is a one-time task for the Gmail sender account. The exact steps are in [docs/00 - Committee Handbook.md](docs/00%20-%20Committee%20Handbook.md#gmail-alerts-optional). Do not share or upload the downloaded Google client JSON or Gmail token files.
