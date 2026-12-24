# JoeRoom Committee User Guide

This guide is for authorised committee members. It uses the labels shown in JoeRoom and avoids technical setup. See the [Committee Handbook](00%20-%20Committee%20Handbook.md) for the full all-in-one reference.

## Committee dashboard

From the employee-selection screen, choose **Committee Login** and enter the committee PIN. The dashboard shows the current workload and has tiles for every committee area.

Committee Home also reports waiting Merch, Pie Day, and Beer Shout entries even when no normal orders are waiting.

| Dashboard tile | Use it for |
| --- | --- |
| Billing Cycles | Freeze orders, download and email transfer files, and import final workbook totals. |
| Order Management | Review or correct an order. Deleting an order restores both stock and the employee balance. |
| Inventory | Count/adjust stock, see low-stock products, and make a shopping list. |
| Menu Management | Add/edit/archive products, pricing, categories, stock, and reorder levels. |
| SQN Merch | Manage merch items and add purchases to an employee's Joe Bill. |
| Employee Management | Roster, balances, imports, archive/restore, and blacklist actions. |
| Sales Reports | Sales by employee, product, or category, plus a read-only **Pie Day** history tab for finalized bakery totals and individual orders. |
| Inventory Reports | Current stock, low stock, and stock movement history, plus a read-only **Pie Day items** tab for external bakery quantities (not JoeRoom stock). |
| Settings | PIN, email alerts, rules, backups, restore, and PC transfer. |

## Pie Day bakery workflow

Pie Day runs on Tuesday from the one shared JoeRoom laptop. It starts when staff save the bakery, not at a fixed clock time.

1. Open **Pie Day bakery** from the committee dashboard. Select a saved bakery profile or add one with its phone number, address, and menu. Saving the bakery opens the event and enables the **Pie Day** action on the regular ordering screen.
   If the catalogue is still in the old workbook, use **Import bakery menu from Excel** first. Review the bakery/item preview, then confirm the import. Saved profiles are updated for future selections; an active event is not changed.
   To clean up old data, archive a bakery or menu item first, then use **Remove** and confirm twice for permanent removal. JoeRoom blocks removal when an item appears in an order. Removing a saved bakery detaches only its reusable-profile link while preserving the event's copied bakery details and history. Archived bakeries show **Restore to use** before they can be selected again.
   The Pie Day screen is split into three compact tabs: **Orders** keeps the current order summary and review/finalize actions together, **Bakery & menu** has a searchable active/all/archived menu and the saved bakery selector, and **History & refunds** contains finalized records. Workbook import is under **Advanced tools** so the everyday flow stays uncluttered.
2. The employee screen shows **Pie Day is on**. Each person opens **View or edit my order**, selects their own card, chooses quantities, reviews the exact charge, and confirms. Repeat quantities are allowed but receive a warning. The exact amount is added to that card's balance immediately as a pending Pie Day charge.
   A person can reopen their current order to replace it, or cancel it while ordering is still open; JoeRoom releases the pending Pie Day amount from the card balance immediately.
   On a Tuesday with no Pie Day event open, the top action says **Set up Pie Day**. Open it and choose **Manage Pie Day** to choose a bakery and open the event for everyone; this setup path does not require the separate Committee Login button. After finalization, the employee entry stays hidden until the next Tuesday. The app uses the shared PC's local date and time for this rule.
   While a person is already in the regular ordering screen, the **Pie Day** category is hidden from the sidebar. Use the compact **Order Pie Day** action beside **Start Beer Shout** to open the same bakery menu; it changes to **View/edit Pie Day** when that card already has an order. The nearby banner names the bakery and explains the action.
   Staff can use **Manage Pie Day** in the employee screen's Pie Day options to open the Pie Day administration screen directly. Its back and Escape actions return to employee selection for this entry path. The ordinary **Committee Login** button still opens the full committee dashboard.
3. Select **Generate Pie Day review** when ready to phone the bakery. The app pauses new Pie Day edits and shows item totals, prices, employee totals, and affected orders in separate aggregate and individual tabs. Pie Day no longer creates an Excel order sheet.
4. If the menu or prices need changing, cancel the review, edit the menu, and generate the review again. Affected people must reconfirm. If the bakery is closed or unsuitable, use **Cancel and choose a different bakery**; this releases the old event's pending charges and creates a replacement event.
5. Select **Finalize order & end Pie Day** only after the phone order is confirmed. The final screen stores immutable aggregate and individual snapshots in the app. Pie Day history is committee-only. In the newest history entry, expand an employee card and choose **Refund or adjust this order** when the bakery supplies fewer items or confirms a different price. Set the actual quantity and price for each item, enter a reason, and check the preview: a lower total credits the employee and a higher total adds a Pie Day charge. The original charge remains unchanged and the correction is recorded as an append-only audit entry. Older frozen history is read-only; an older event is correctable only while it has not been exported and its balance is still open.
   After finalization, the next Tuesday can be started as a new event; the previous event remains available in Pie Day history.

The next billing freeze keeps Pie Day separate in the Tick Transfer workbook under **Pie Day Bills**. It is a dollar column, not ticks, and may be copied separately into Joe Bill Manager. Normal billing-cycle snapshots and Excel exports remain unchanged.

## Employees

### Add or correct a card

1. Open **Employee Management**.
2. Select **Add Employee**, or **Edit** on the card you need.
3. Check the display name and service number before saving.
4. Use **Archive** rather than deleting a person who has order or balance history.

An archived card does not show in ordering. Select **Restore** to make it active again. For an accidental, unused card, select **Delete card** after archiving it and complete both explicit confirmations. JoeRoom blocks deletion of a card with a balance, orders, or billing history, so leave those cards archived.

### Transfer ticks and same-person cards

When two cards belong to the same person, use **Transfer ticks** on the mistaken archived card. Choose the correct survivor, select **Compare cards**, check that both records belong to the same person, then review and confirm. The transaction moves open orders and the current balance or credit once, including live Merch and Pie Day records. Conflicts block the transfer. A merged source card is read-only.

### Import employees

Use **Import Joe Bill Manager** for an approved `.xlsx` or `.xlsm` Joe Bill Manager workbook. Use **Import CSV** for a roster CSV. For CSV imports, first choose **Download Template**, fill it in without changing its headings, preview the result, then confirm.

Take a backup before importing. Read the preview carefully: it tells you what will be added or skipped.

### Balance and blacklist

The committee may clear a blacklist after a payment is settled by selecting **Clear blacklist** on the employee card. Do not clear a blacklist simply to allow an order if the account remains unresolved.

## Menu and stock

### Add a menu product

1. Open **Menu Management** and select **Add Menu Item**.
2. Enter a clear product name, category, price, **Ready to sell** quantity, **Storage** quantity, and reorder level.
3. Save and check that the item appears in ordering.

If a product is not sold temporarily, archive it. This hides it from ordering but keeps historical reports accurate. An unused archived test product can be permanently removed after two confirmations. Products with sales or stock history must remain archived.

### Stock adjustments

JoeRoom separates stock on the shelf/fridge from stock in Storage. Use **Ready to sell** only for items employees can order right now. Record deliveries in **Storage**, then use **Move from storage** when items are physically put on the shelf or in the fridge. Before confirming the move, enter the current Ready / shelf / fridge count; JoeRoom records the signed variance and applies the physical count and Storage transfer together. If the digital count changed while the dialog was open, recount and try again. Select the dated batch, or select **Legacy stock** for quantities recorded before Restock History. For dated stock, choose **Keep current price** when no later price change is wanted, or **Use batch price** to apply the planned price immediately when empty or after mixed ready stock sells out under Policy 2.

For a supermarket run, select **Record a restock**. Add the receipt photos, split a photo when it contains multiple receipts, and review every suggested line. JPEG, PNG, and WebP photos are read locally; PDFs and other formats remain attached for manual entry. A clear receipt-name match may be selected automatically, but confirm it before continuing. Match the line to the right JoeRoom item, check package quantity and receipt total, then choose its future sale price. The batch appears in **Restock history** with its receipt, received date, supplier cost, and planned sale price.

Press **Esc** to close the current dialog, return to the previous restock step, or go back to the appropriate previous screen.

If you move a batch into a non-empty fridge at a different price, JoeRoom keeps the existing fridge price for all mixed items until the fridge sells out. It will show each batch's date, quantity, and planned price and ask which one price should apply next.

Set the **Low-stock trigger** to the amount at which the committee wants to be alerted, and the **Restock target** to the desired Ready to sell quantity after shopping. For example: trigger `3`, target `10` means JoeRoom flags the item when three remain and recommends buying seven.

Use **Inventory** to record deliveries, stock takes, breakages, returns, or other changes. Use a meaningful reason so the next committee can understand the history.

Orders reduce Ready to sell stock automatically. If a product cannot be added to an order, check that it is active and has available Ready to sell stock; Storage stock is intentionally unavailable until moved.

## Orders

The normal employee order flow records orders automatically. Use **Order Management** only to review or correct an order.

Deleting an order is a correction action: it refunds the employee’s balance and restores its stock. Confirm the correct order before deleting it.

Moving one unchanged pending order to another active card keeps its saved sale price and stock. Retained items keep their saved price when quantities are edited, while genuinely new items use current pricing. Exported and Beer Shout-backed orders cannot be edited. Checkout and Merch purchase failures protect stock and balances from partial changes.

## Employee feedback

The employee screen has a **Share feedback** button. Users can select a suggestion, improvement, or problem/bug, then email it to the committee. They may leave an optional name/contact for a reply. The feature uses the same Gmail connection as new-card alerts, so confirm Gmail with **Settings → Send test email** before relying on it.

## Billing cycles

1. Make a data backup in **Settings**.
2. Open **Billing Cycles**.
3. Check the billing period. It defaults from the previous freeze date to today, but both dates can be edited for this cycle.
4. Freeze the waiting orders. JoeRoom downloads the tick-transfer workbook and, when Gmail is connected, emails that workbook together with the aggregate Sales Analysis PDF for the selected period to the committee address.
5. Complete the normal Joe Bill Manager process outside JoeRoom.
6. Upload the completed Master workbook into the same JoeRoom cycle.
7. Review the total/name preview. Unknown names and invalid totals need fixing. Duplicate or ambiguous Master employee rows are skipped rather than guessed. Multiple `Print BILLS` rows mapping to one JoeRoom card block the import. A person deliberately removed from the Master `Print BILLS` sheet is shown separately as **Cards removed from Print BILLS**. Applying it archives that JoeRoom card while retaining its balance and history.
8. Apply final totals only when the preview is correct.

JoeRoom preserves a copy of the frozen transfer and final workbook. Editing the displayed period does not change which orders are frozen: all waiting orders are included. Purchases made after freezing are not lost; they remain waiting for the next cycle.

A genuine `$0.00` total stays as a zero-tick audit line. Every `$5.00` item remains two `$2.50` ticks by price, not by product name. The saved transfer remains available if email or settings fail. Changing a download filename does not replace the saved workbook. Merch purchases made after a freeze remain available when the next cycle is imported.

Only remove a person from `Print BILLS` when they have genuinely left the Master roster or the committee has handled their account outside JoeRoom. It is not a way to erase a balance.

## Settings

### PIN

Use **Update Committee PIN** to replace the existing four-digit PIN. The same PIN opens **SQN Merch** from Committee Home, so there is no separate Merch PIN to configure. Tell only authorised committee members the new value.

### Theme and experience

Choose **Standard**, a named seasonal theme, or **Auto seasonal** in Settings. You can choose a holiday manually. Auto seasonal uses Good Friday through Easter Monday as well as the existing Christmas, Halloween, and Matariki dates.

### Warning and automatic blacklist rules

Set the warning amount/days first, then the higher blacklist amount/days. JoeRoom automatically checks the blacklist rule when cards are viewed and when an order is placed.

### Email alerts

Use **Committee email alerts** to set one or more committee recipient addresses. These settings cover new cards, employee feedback, and billing exports (the tick-transfer workbook and aggregate Sales Analysis PDF). To connect Gmail, follow the Google setup in the [Committee Handbook](00%20-%20Committee%20Handbook.md#gmail-alerts-optional), then use **Send test email**.

### Data safety

Use **Download data backup** routinely. Use **Download PC transfer kit** for a new PC. The **Restore JoeRoom data** action replaces the current data; it requires typing `RESTORE` and JoeRoom keeps a pre-restore safety copy.

## What to do when unsure

1. Stop before confirming a restore, delete, large import, or final billing totals.
2. Make a backup if possible.
3. Ask another committee member to check the action.
4. Capture a screenshot if JoeRoom shows an error.
