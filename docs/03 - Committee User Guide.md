# JoeRoom Committee User Guide

This guide is for authorised committee members. It uses the labels shown in JoeRoom and avoids technical setup. See the [Committee Handbook](00%20-%20Committee%20Handbook.md) for the full all-in-one reference.

## Committee dashboard

From the employee-selection screen, choose **Committee Login** and enter the committee PIN. The dashboard shows the current workload and has tiles for every committee area.

| Dashboard tile | Use it for |
| --- | --- |
| Billing Cycles | Freeze orders, download and email transfer files, and import final workbook totals. |
| Order Management | Review or correct an order. Deleting an order restores both stock and the employee balance. |
| Inventory | Count/adjust stock, see low-stock products, and make a shopping list. |
| Menu Management | Add/edit/archive products, pricing, categories, stock, and reorder levels. |
| Employee Management | Roster, balances, imports, archive/restore, and blacklist actions. |
| Sales Reports | Sales by employee, product, or category. |
| Inventory Reports | Current stock, low stock, and stock movement history. |
| Settings | PIN, email alerts, rules, backups, restore, and PC transfer. |

## Employees

### Add or correct a card

1. Open **Employee Management**.
2. Select **Add Employee**, or **Edit** on the card you need.
3. Check the display name and service number before saving.
4. Use **Archive** rather than deleting a person who has order or balance history.

An archived card does not show in ordering. Select **Restore** to make it active again. For an accidental, unused card, select **Remove** after archiving it and confirm twice. JoeRoom blocks removal of a card with a balance, orders, or billing history; leave those cards archived.

### Import employees

Use **Import Joe Bill Manager** for an approved `.xlsx` or `.xlsm` Joe Bill Manager workbook. Use **Import CSV** for a roster CSV. For CSV imports, first choose **Download Template**, fill it in without changing its headings, preview the result, then confirm.

Take a backup before importing. Read the preview carefully: it tells you what will be added or skipped.

### Balance and blacklist

The committee may clear a blacklist after a payment is settled by selecting **Clear blacklist** on the employee card. Do not clear a blacklist simply to allow an order if the account remains unresolved.

## Menu and stock

### Add a menu product

1. Open **Menu Management** and select **Add Menu Item**.
2. Enter a clear product name, category, price, current stock, and reorder level.
3. Save and check that the item appears in ordering.

If a product is not sold temporarily, archive it. This hides it from ordering but keeps historical reports accurate. An unused archived test product can be permanently removed after two confirmations. Products with sales or stock history must remain archived.

### Stock adjustments

Use **Inventory** to record deliveries, stock takes, breakages, returns, or other changes. Use a meaningful reason so the next committee can understand the history.

Orders reduce stock automatically. If a product cannot be added to an order, check that it is active and has available stock.

## Orders

The normal employee order flow records orders automatically. Use **Order Management** only to review or correct an order.

Deleting an order is a correction action: it refunds the employee’s balance and restores its stock. Confirm the correct order before deleting it.

## Employee feedback

The employee screen has a **Share feedback** button. Users can select a suggestion, improvement, or problem/bug, then email it to the committee. They may leave an optional name/contact for a reply. The feature uses the same Gmail connection as new-card alerts, so confirm Gmail with **Settings → Send test email** before relying on it.

## Billing cycles

1. Make a data backup in **Settings**.
2. Open **Billing Cycles**.
3. Check the billing period. It defaults from the previous freeze date to today, but both dates can be edited for this cycle.
4. Freeze the waiting orders. JoeRoom downloads the tick-transfer workbook and, when Gmail is connected, emails the same file to the committee address.
5. Complete the normal Joe Bill Manager process outside JoeRoom.
6. Upload the completed Master workbook into the same JoeRoom cycle.
7. Review the total/name preview and resolve any errors.
8. Apply final totals only when the preview is correct.

JoeRoom preserves a copy of the frozen transfer and final workbook. Editing the displayed period does not change which orders are frozen: all waiting orders are included. Purchases made after freezing are not lost; they remain waiting for the next cycle.

## Settings

### PIN

Use **Update Committee PIN** to replace the existing four-digit PIN. Tell only authorised committee members the new value.

### Warning and automatic blacklist rules

Set the warning amount/days first, then the higher blacklist amount/days. JoeRoom automatically checks the blacklist rule when cards are viewed and when an order is placed.

### Email alerts

Use **Committee email alerts** to set one or more committee recipient addresses. These settings cover new cards, employee feedback, and billing exports. To connect Gmail, follow the Google setup in the [Committee Handbook](00%20-%20Committee%20Handbook.md#gmail-alerts-optional), then use **Send test email**.

### Data safety

Use **Download data backup** routinely. Use **Download PC transfer kit** for a new PC. The **Restore JoeRoom data** action replaces the current data; it requires typing `RESTORE` and JoeRoom keeps a pre-restore safety copy.

## What to do when unsure

1. Stop before confirming a restore, delete, large import, or final billing totals.
2. Make a backup if possible.
3. Ask another committee member to check the action.
4. Capture a screenshot if JoeRoom shows an error.
