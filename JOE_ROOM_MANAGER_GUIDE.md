# Joe Room Manager - Quick Start Guide

## Overview
Joe Room Manager is a touch-friendly point-of-sale system for workplace staff rooms. It tracks food and drink purchases, manages inventory automatically, and generates fortnightly billing reports.

## Committee PIN
**Default PIN**: 0717

## Key Features

### For Employees
1. **Quick Ordering**
   - Search or browse employee list
   - Tap your name to start ordering
   - Browse categories or search menu items
   - Add items to cart, adjust quantities
   - Submit order (automatically updates inventory and balance)
   - See confirmation screen

2. **Automatic Session Timeout**
   - 60 seconds of inactivity returns to employee selection
   - Prevents accidental orders

### For Committee Members

#### Access Committee Functions
- Click "Committee Login" on employee selection screen
- Enter PIN: 0717 using touch number pad

#### Dashboard
View key statistics:
- Orders waiting for billing export
- Total sales since last export
- Low stock items count
- Blacklisted employees
- Active employees
- Last billing export date

#### Menu Manager
- Add/edit/delete menu items
- Change prices and categories
- Update stock levels and reorder levels
- Activate/deactivate items

#### Employee Management
- Add/edit/delete employees
- Import employee names directly from a Joe Bill Manager `.xlsx` or `.xlsm` workbook; military ranks and civilian names are preserved exactly
- View balances
- Remove blacklist status (when payment received)
- Activate/deactivate employees

#### Inventory Management
- View all items or low stock items
- Adjust stock levels with reasons
- View shopping list (items needing restock)
- Track inventory history

#### Billing Cycles
- Freeze every waiting order into a Joe Cabinet tick-transfer workbook
- The frozen transfer is kept permanently and can be downloaded again at any time
- Continue accepting purchases while the committee completes the Master workbook; those purchases belong to the next cycle
- Upload the completed Master workbook and preview the `Print BILLS` `TOTAL` values before applying them
- The final app balance is the official Master total plus purchases made after the cycle was frozen; a negative total remains a credit

#### Reports
- **Sales Reports**: View by employee, by item, or by category
- **Inventory Reports**: Current inventory, low stock, and history

#### Settings
- Update committee PIN

## Automatic Features

### Blacklisting
- Employees with balance >$50 are automatically blacklisted
- Blacklisted employees cannot place orders
- Committee can remove blacklist after payment

### Inventory Tracking
- Every order automatically reduces stock
- Low stock alerts when current stock < reorder level
- All adjustments recorded in history

### Order Processing
1. Order submitted
2. Stock reduced automatically
3. Employee balance updated
4. Blacklist check performed
5. Order recorded for billing

## Categories
1. Chocolate
2. Muesli Bars, Nuts, Chips, Noodles, Soup and Rice
3. Biscuits and Cookies
4. Misc
5. Drinks (Non Alcoholic)
6. Drinks (Alcoholic)
7. Freezer Items

## Fortnightly Workflow
1. Committee logs in and opens **Billing Cycles**.
2. Freeze all waiting orders and download the tick-transfer workbook. It lists every active employee alphabetically, including people with zero ticks.
3. Copy the `$0.50`–`$4.50` tick columns as one block into the matching tick columns in the current Joe Bill Manager cycle sheet, run **Print Bill Cycle**, then email the single generated bills spreadsheet as usual.
4. Save the completed Master workbook and upload it back to JoeRoom.
5. Check the name/total preview. Unknown, duplicate, or missing names block the import.
6. Apply the final totals. JoeRoom keeps later purchases in the next cycle and retains both frozen and final workbook snapshots.

## Touch-Friendly Design
- Large buttons (minimum 56px height)
- Generous spacing
- Clear visual feedback
- No hover states (tablet-optimized)
- Easy to use with gloves or stylus

## Technical Details
- Works on Windows and Android tablets
- Light mode optimized for tablet screens
- Auto-saves all data to database
- No manual data entry required after setup

## Support
All employee and menu data can be managed through the Committee Dashboard - no coding required.
