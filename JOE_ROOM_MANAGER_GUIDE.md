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
- View balances
- Remove blacklist status (when payment received)
- Activate/deactivate employees

#### Inventory Management
- View all items or low stock items
- Adjust stock levels with reasons
- View shopping list (items needing restock)
- Track inventory history

#### Billing Export
- Generate Excel workbook for any date range
- Exports orders grouped by employee and price
- Automatically marks orders as exported
- Downloads as "Billing Export.xlsx"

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
1. Committee logs in
2. Go to "Billing Export"
3. Select date range (usually last 14 days)
4. Generate export
5. Download Excel file
6. Transfer data to master billing workbook
7. Orders are marked as exported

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
