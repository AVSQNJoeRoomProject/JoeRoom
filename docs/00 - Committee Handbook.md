# JoeRoom Committee Handbook

This handbook is for committee members who use JoeRoom to run the room. It does not assume computer or coding knowledge.

## The three things to remember

1. Start JoeRoom from its desktop or Start Menu shortcut. Do not open the project folders.
2. Make a **Settings → Download data backup** before every update and every billing cycle.
3. If you are unsure about a destructive action, stop and ask another committee member before pressing the final button.

## What JoeRoom does

JoeRoom is a local-first app, not a completely offline app. Employee purchases, balances, stock, menu items, reports, and billing cycles work on the device without internet. Internet is required for Gmail alerts and downloading/installing updates.

| Task | Where to go |
| --- | --- |
| Start an employee order | Employee selection screen |
| Add a visitor or new employee card | **New here? Add your card** |
| Share an idea or report a problem | **Share feedback** on the employee screen |
| Manage staff cards and balances | **Committee Login → Employee Management** |
| Edit products or prices | **Committee Login → Menu Management** |
| Adjust stock or find items to buy | **Committee Login → Inventory** |
| Make billing transfer / import final totals | **Committee Login → Billing Cycles** |
| Make a backup or change rules | **Committee Login → Settings** |

Committee Home also reports waiting Merch, Pie Day, and Beer Shout entries even when no normal orders are waiting.

## Pie Day bakery orders

Pie Day is a Tuesday-only, shared-laptop workflow. It is separate from normal JoeRoom stock and sales, but its exact charge is shown in the employee card balance immediately so nobody is surprised at billing time.

### Start the event

1. On Tuesday morning, open **Committee Login → Pie Day bakery**.
2. Select a saved bakery profile, or add a new bakery with its phone number, address, and menu. The profile is reusable for future Tuesdays; editing it does not silently change an event already in progress.
3. Save the bakery for this Tuesday. This starts Pie Day and enables the **Pie Day** action on the employee ordering screen. From that action's options, staff can choose **Manage Pie Day** to open the administration screen directly; its back and Escape actions return to employee selection. The separate **Committee Login** route still opens the dashboard.

If the bakery catalogue is still in the old Excel workbook, use **Import bakery menu from Excel** first. JoeRoom previews every bakery and priced item from the workbook&apos;s **Database** tab, then creates or updates saved profiles after confirmation. This prepares future selections and does not change an active Tuesday event.

### Take employee orders

- The employee screen shows **Pie Day is on** at the top. On the shared laptop, the employee opens the Pie Day options, chooses **View or edit my order**, then selects their own name card.
- On a Tuesday with no event open, the top action says **Set up Pie Day**. Open it and choose **Manage Pie Day** to choose a bakery and open Pie Day for everyone; this setup path does not require Committee Login. After finalization, the employee entry stays hidden until the next Tuesday. The app uses the shared PC's local date and time for this Tuesday rule.
- A person may order several different bakery items and more than one of an item. The review step warns when a repeated quantity is being submitted, just like a large normal order.
- The employee sees the exact charge before confirming. JoeRoom adds that amount to the employee balance as a pending Pie Day reservation; replacing an order changes the reservation by the difference.
- While ordering remains open, the card owner can cancel the order; the pending amount is released immediately. A finalized event is retained as history and does not block starting the next Pie Day.

### Review, amend, and finish

1. In **Pie Day bakery**, select **Generate Pie Day review**. Ordering pauses while the committee checks the in-app item quantities, employee amounts, bakery prices, and affected orders. The review has separate aggregate and individual tabs; no Pie Day order workbook is created.
2. If something is wrong or unavailable, cancel the review, edit the menu, and generate the review again. JoeRoom shows affected orders that need reconfirmation. If the bakery itself must change, use **Cancel and choose a different bakery**; the old event is retained as cancelled and its reservations are released.
3. When the phone order is correct, select **Finalize order & end Pie Day**. This freezes the item and employee totals, releases temporary reservations without double-charging, and records separate Pie Day ledger entries.
4. The finalized screen records immutable aggregate totals and individual order snapshots in the app. Pie Day history remains committee-only. To fix a bakery shortage, a missing item, or a price difference, expand the employee order in the newest history entry and choose **Refund or adjust this order**. Set the quantity supplied and price for each item, enter a reason, and review the balance change before saving. A lower total immediately credits the employee; a higher total adds a Pie Day charge. The original charge is never rewritten: each correction is an append-only audit entry. Older frozen history is read-only; an older event is correctable only while it has not yet been exported and its balance is still open.

### Pie Day billing

At the next billing freeze, the Tick Transfer workbook contains a separate **Pie Day Bills** column. It is a dollar amount, not ticks, and can be copied into the appropriate Joe Bill Manager field separately from the normal tick columns. Refunds appear as negative Pie Day amounts. Existing ordinary billing-cycle snapshots and workbook rules are unchanged.

## Start and finish the day

### Start

1. Turn on the Surface Go and open **JoeRoom**.
2. Wait for the employee-selection screen.
3. Confirm today’s date/time looks sensible. If it is wrong, correct Windows date/time before taking orders.
4. If a committee member is preparing the room, check **Inventory** for low-stock items.

### During the day

- Employees select their own card and place orders.
- New people can add a temporary card for that day or an ongoing card. The committee can review these later in **Employee Management**.
- Anyone can use **Share feedback** to send a suggestion, improvement idea, or problem report to the committee.
- If the top ordering controls are needed, use **Browse**, **Cart**, search, and sort; the menu list scrolls underneath them.
- When one or more active menu items are discounted, the employee-selection screen shows a prominent **Discounts active** banner so staff know to check the reduced prices after choosing a card.
- Do not let people order using someone else’s card.

### Finish

1. Check that there are no unresolved issues in the cart of the person currently using the screen.
2. Close JoeRoom normally using the window close button.
3. There is no separate Save button for orders: JoeRoom saves changes as they are made.

## Employee ordering

### Existing employee

1. Find the employee by scrolling or using search.
2. Tap their card.
3. Use **Browse**, search, or sort to find items.
4. Tap **Add** for each item.
5. Open **Cart** to change quantities or remove an item.
6. Confirm and submit the order.

JoeRoom reduces stock, adds the value to the employee’s balance, and places the order into the next open billing cycle automatically.

### New employee or visitor

1. On the employee-selection screen, tap **New here? Add your card**.
2. Enter the person’s first and last name. Enter a service number if available.
3. Choose one of the card types:
   - **Temporary visitor card** — hidden automatically at the end of the day.
   - **Ongoing roster card** — stays active until the committee archives it.
4. Submit the form. The person can order immediately.

If Gmail alerts are connected, the committee receives an email about the new card. An email failure does **not** prevent the card being created; review new cards in **Employee Management**.

## Feedback from users

The employee screen has a **Share feedback** button so users can send ideas and report problems without needing the committee PIN.

1. Tap **Share feedback**.
2. Select **Suggestion**, **Improve something**, or **Problem or bug**.
3. Write the message. A name/contact is optional if the person wants a reply.
4. Select **Send to committee**.

JoeRoom only displays the success message after the committee email has been accepted for sending. If it cannot email the message, the form remains available so the user can try again or speak to a committee member.

## Committee Login and dashboard

1. From the employee-selection screen, tap **Committee Login**.
2. Enter the committee PIN.
3. Use the dashboard tiles to open the required area.

Keep the PIN within the authorised committee. If it is compromised, go to **Settings → Update Committee PIN** and change it.

## Employee Management

Use this page to keep the roster correct.

### Add or edit one person

1. Open **Employee Management**.
2. Select **Add Employee**, or select **Edit** on an existing card.
3. Enter the name, service number when available, and current balance if appropriate.
4. Save.

### Import a roster

- Select **Import Joe Bill Manager** to bring in employee names from an approved Joe Bill Manager `.xlsx` or `.xlsm` workbook.
- Select **Import CSV** for a spreadsheet-style roster. Download the template first, use its headings, preview the import, then confirm it.
- Always make a data backup before a large import.

### Archive, restore, or blacklist

- **Archive** hides a card from ordering but preserves its history. It is safer than deleting.
- **Restore** returns an archived card to ordering.
- **Delete card** is available only for an archived card that was never used. It permanently removes an accidental or test card after two explicit confirmation prompts. If JoeRoom says the card must stay archived, it has a balance, order, or billing history and must be kept for the records.
- **Clear blacklist** should be used only after the account has been resolved.
- Use committee blacklist only when a manual suspension is necessary. Automatic blacklist rules are managed in Settings.

### Transfer ticks and same-person cards

When two cards belong to the same person, use **Transfer ticks** on the mistaken archived card. Choose the correct survivor, select **Compare cards**, check that both records belong to the same person, then review and confirm. The transaction moves open orders and the current balance or credit once, including live Merch and Pie Day records. Conflicts block the transfer. A merged source card is read-only.

## Menu and inventory

### Menu Management

Use **Menu Management** to add or edit a product name, category, price, **Ready to sell** quantity, **Storage** quantity, and reorder level. Archive a product instead of deleting it when it may appear in past orders. An unused archived test product can be selected and permanently removed; products with sales or stock history must remain archived.

### Inventory

JoeRoom keeps two stock counts: **Ready to sell** (physically on the shelf or in the fridge) and **Storage** (kept away and not yet available to order). Use **Inventory** to receive or correct a delivery in Storage, then select **Move from storage** once the items are physically put on the shelf or in the fridge. The move dialog now asks for the current Ready / shelf / fridge count and records the physical variance together with the Storage transfer. If the count changed while the dialog was open, JoeRoom rejects the move without partial changes and asks for a fresh count. Choose the dated batch being moved, or choose **Legacy stock** when the quantity was recorded before Restock History. For a dated batch, explicitly choose **Keep current price** or **Use batch price** before confirming. Only Ready to sell stock can be ordered. Use the search box to find an item by name or category; **Has storage** and **Needs moving** are useful filters for drinks.

### Record a supermarket restock

Use **Record a restock** for a supermarket run. Add one or more receipt photos, split a photo if it contains several receipts, then check each draft line before saving. JPEG, PNG, and WebP photos are read locally; PDFs and other files stay attached for manual entry. JoeRoom may preselect one clear matching menu item, but the committee must check it. Match or create the item, confirm the package quantity and receipt total, then choose the future sale price. The batch is saved to **Restock history** and Storage with its received date, supplier cost, and planned price.

When moving a batch to the fridge, check the current fridge price and the selected batch price. **Keep current price** leaves that price in place now and after the fridge empties, clearing any queued next price. **Use batch price** applies immediately when the fridge is empty; if differently priced stock is mixed, JoeRoom keeps the current price until the fridge empties and then applies the selected next price. Older Storage stock without a batch record can still be selected as **Legacy stock** and always keeps the existing price.

Press **Esc** to close the top open dialog. If no dialog is open, Esc returns to the previous restock step or the appropriate previous JoeRoom screen.

For each product, set a **Low-stock trigger** and a **Restock target**. The trigger tells JoeRoom when to put the item on the low-stock/shopping list; the target tells it what quantity to buy back up to. For example, “flag at 3, target 10” shows the item when three remain and suggests buying seven. Enter a clear reason for every adjustment. Use the low-stock view and shopping list before restocking.

## Balances, warnings, and blacklisting

JoeRoom can show a warning when a balance has been high for too long, then automatically blacklist the employee at a higher amount/longer duration.

1. Open **Settings → Warning & Blacklist Rules**.
2. Set the warning balance and number of days.
3. Set the higher automatic blacklist balance and number of days.
4. Select **Save Thresholds**.

A blacklisted employee cannot place an order. When their account is settled, open their employee card and select **Clear blacklist**.

## Seasonal settings

Choose a holiday pack manually in Settings or choose **Auto seasonal**. Auto seasonal includes Good Friday through Easter Monday and keeps the existing Christmas, Halloween, and Matariki dates.

## Billing cycles

Use a billing cycle so the transferred orders do not change while the Joe Bill Manager workbook is completed.

1. Open **Settings** and select **Download data backup**.
2. Open **Billing Cycles**.
3. Check the billing period. JoeRoom defaults it from the last freeze date to today; edit either date if the committee needs a different label for this cycle.
4. Freeze the waiting orders. JoeRoom downloads the tick-transfer workbook and, when Gmail is connected, emails that workbook together with the aggregate Sales Analysis PDF for the selected period to the committee address.
5. Copy the tick columns into the current Joe Bill Manager cycle workbook and complete the usual billing process.
6. Save the completed Master workbook.
7. Return to the same cycle in JoeRoom and upload that completed workbook.
8. Check the employee/total preview. Unknown names and invalid totals need fixing. Duplicate or ambiguous Master employee rows are skipped rather than guessed. Multiple `Print BILLS` rows mapping to one JoeRoom card block the import. If someone was deliberately removed from the Master `Print BILLS` sheet, JoeRoom lists them under **Cards removed from Print BILLS** instead. Applying the import archives those JoeRoom cards while keeping their existing balance and history.
9. Apply the final totals.

JoeRoom keeps the frozen transfer file and final workbook copy. Changing the displayed period does not leave orders behind: every order waiting at the moment of freezing is included, while orders made after freezing belong to the next cycle.

A genuine `$0.00` total stays as a zero-tick audit line. Every `$5.00` item remains two `$2.50` ticks by price, not by product name. The saved transfer remains available if email or settings fail. Changing a download filename does not replace the saved workbook. Merch purchases made after a freeze remain available when the next cycle is imported.

Do not remove a person from `Print BILLS` merely to clear a JoeRoom balance. Removing them is for a person who has genuinely left the Master roster or whose account has been settled by the committee outside JoeRoom. Their card is archived so they cannot make new kiosk orders; their historical record remains available.

## Orders

Moving one unchanged pending order to another active card keeps its saved sale price and stock. Retained items keep their saved price when quantities are edited, while genuinely new items use current pricing. Exported and Beer Shout-backed orders cannot be edited. Checkout and Merch purchase failures protect stock and balances from partial changes.

## Reports

Use **Sales Reports** to view sales by employee, item, or category. Its read-only **Pie Day** tab shows finalized bakery totals and individual orders. Use **Inventory Reports** to review current stock, low stock, and stock history. Its read-only **Pie Day items** tab shows external bakery quantities and never changes JoeRoom stock. Check report date ranges before sharing or relying on a report.

## Backups, restore, and PC moves

### Routine backup

1. Go to **Settings → Data Backup & PC Transfer**.
2. Select **Download data backup**.
3. Save the ZIP to a USB drive or approved secure location, not only the Surface Go desktop.

Do this before updates, before billing, and after important roster changes.

### Restore a backup

Restoring replaces the current roster, orders, balances, and settings with the chosen backup.

1. Close other JoeRoom windows.
2. In **Settings**, choose the ZIP or `JoeRoom.db` backup file under **Restore JoeRoom data**.
3. Type `RESTORE` exactly.
4. Select **Restore selected data**.
5. Restart JoeRoom when prompted.

JoeRoom checks the file first and keeps a dated safety copy before replacing the database.

### Move to another PC

1. On the old PC, select **Download PC transfer kit**.
2. Put the downloaded ZIP and the current JoeRoom installer into the same USB/approved transfer folder.
3. On the new PC, install JoeRoom and open it once.
4. In JoeRoom Settings, restore the transfer ZIP.
5. If Gmail alerts are used, reconnect Gmail on the new PC; do not copy Gmail tokens.

## Gmail alerts (optional)

Gmail alerts tell the committee when a person self-adds a card or sends feedback. They use HTTPS and do not need a Gmail app password.

### Inside JoeRoom

1. Go to **Settings → Committee email alerts**.
2. Enter and save the committee email address. Use commas for more than one recipient.
3. Upload the downloaded Google client JSON using **Choose Google client JSON** and **Save Google client file**.
4. Select **Connect Gmail** and sign in as the Gmail sender account.
5. Approve the requested send-email access in the normal browser.
6. Return to JoeRoom and select **Send test email**.

### One-time Google setup

This must be done in the Google Cloud project that owns the sender account.

1. Sign in to [Google Cloud Console](https://console.cloud.google.com/) as the Gmail sender account and create/select the `JoeRoom` project.
2. Go to **APIs & Services → Library**, find **Gmail API**, and select **Enable**.
3. Go to **Google Auth Platform → Branding**. Set the app name to `JoeRoom`, and provide the sender account as the support and developer contact email.
4. Go to **Audience**, choose **External**, keep the project in **Testing**, and add the sender Gmail account under **Test users**.
5. Go to **Data Access** and add `https://www.googleapis.com/auth/gmail.send` if Google asks you to select the Gmail send scope.
6. Go to **Clients → Create client**. Choose **Web application**.
7. Under **Authorised redirect URIs**, enter this exact address:

   `http://127.0.0.1:8000/api/settings/gmail/oauth-callback`

8. Create the client and download the JSON file. Upload it in JoeRoom as described above.

If Google displays **Access blocked**, return to **Audience** and make sure the exact sender Gmail address is listed as a test user. If Google displays `redirect_uri_mismatch`, check the redirect address character-for-character, including no trailing slash.

Testing mode is free but Google expires the Gmail connection after seven days. Use **Reconnect Gmail** in JoeRoom when that occurs. Publishing the Google app may remove that testing limit but can require additional Google verification; it does not require an email-service subscription for normal JoeRoom use.

Never email, commit, or upload the Google client JSON or Gmail token files. They are stored only on the local device under `%LOCALAPPDATA%\JoeRoom`.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| JoeRoom will not open | Restart the Surface Go. If it still fails, tell the technical administrator what appears on screen. |
| “JoeRoom already running” | Close the existing JoeRoom window, wait a few seconds, then try again. |
| A card cannot order | Check whether it is archived, temporary and expired, or blacklisted. |
| A product cannot be added | Check that it is active and has enough **Ready to sell** stock. If it is in Storage, move it to the shelf/fridge first. |
| A Gmail test fails | Confirm the committee address, internet, connected Gmail account, and Google test-user setup. |
| Data looks wrong after a change | Stop making changes, make a backup, and ask the committee lead before restoring anything. |

## Getting help

When requesting help, take a screenshot of the full error and note what button was pressed immediately before it appeared. Do not include the committee PIN, Gmail password, OAuth client file, or backup contents in a message.
