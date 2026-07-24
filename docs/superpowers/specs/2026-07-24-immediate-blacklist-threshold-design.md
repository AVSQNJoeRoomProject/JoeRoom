# Immediate Blacklist Threshold Design

## Goal

Add a second, configurable automatic-blacklist rule that suspends an employee immediately when their outstanding balance is above $200, without changing the existing overdue-balance timer.

## Rules

- The existing delayed rule remains configurable and defaults to a balance above $100 for 28 days.
- Crossing the delayed-rule balance starts (or continues) `blacklist_exceeded_since`. The timer only resets when the balance is $100 or less.
- The new immediate rule is configurable and defaults to a balance above $200. It has no day value and takes effect as soon as the balance is above that value.
- Both automatic rules are evaluated independently. A balance above $200 does not pause, reset, or replace the delayed-rule timer.
- The effective suspension state is true when any automatic rule applies or the committee has explicitly blacklisted the employee.
- If a balance falls to or below the immediate threshold, immediate suspension stops applying. The employee remains suspended only if the delayed rule has elapsed or a committee blacklist remains.
- Values are strict thresholds: exactly $100 does not start the delayed timer and exactly $200 does not trigger immediate suspension.

## Settings and migration

- Add `immediate_blacklist_balance_threshold` to settings with a default of `200.0`.
- Existing databases receive the new setting through the normal settings-read compatibility defaults; no existing employee data is changed.
- The committee Settings screen shows the existing delayed rule unchanged and adds a separate "Immediate Blacklist Threshold" panel with one editable balance input.
- Saving blacklist settings re-evaluates every employee so a changed threshold is applied immediately. This uses only the application database selected by the test/runtime environment.

## Manual committee action

- The Edit Employee form has a visible `Blacklist immediately` checkbox for existing employees.
- It reflects the employee's `committee_blacklisted` value when the form opens. A checked box persists a committee blacklist when Update is chosen.
- The separate Clear blacklist action remains the only way to remove a committee blacklist. An unchecked edit form therefore does not silently clear an existing suspension.

## Touch-friendly numeric entry

- Replace every native browser number spinner in the committee interface with one reusable touch number control.
- The control provides at least 48px minus and plus buttons, keeps direct text entry, and uses `inputMode="decimal"` for money or `inputMode="numeric"` for whole-number values so the on-screen keyboard is suitable for the field.
- The field remains an ordinary focusable text input: a physically attached keyboard can type, edit, tab to, and submit it normally.
- Money inputs accept a decimal point when typed. Balance and blacklist controls step by $1, Beer Shout steps by $0.50, and stock, day, and quantity inputs remain whole-number controls with their existing minimum/maximum limits.
- The shared control is used for employee balance, menu stock fields, inventory movement quantity, Beer Shout amount, and warning/blacklist settings.

## Testing and safety

- Add temporary-database tests that prove the immediate rule, exact-threshold boundary, concurrent delayed timer, settings persistence, and manual blacklist updates.
- Run the project safe backend verification script. No installed committee database, backups, builds, or installers are accessed.
