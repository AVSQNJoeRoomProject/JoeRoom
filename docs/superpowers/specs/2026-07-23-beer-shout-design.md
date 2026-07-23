# Beer shout design

## Purpose

Let an employee open a shared, time-limited beer shout that acts like a bar
tab for eligible alcoholic drinks while preserving who received each drink and
who paid for it.

## Starting and managing a shout

- Any employee can start a shout from their own ordering screen.
- They enter any maximum dollar amount and choose 1 hour, 2 hours, or until
  end of today.
- A clear double-confirmation screen shows the maximum amount and exact expiry
  time before activation.
- The shouter can see their active shout's remaining balance and expiry on
  their own ordering screen and can end it early with confirmation.
- Ending or automatic expiry stops new uses immediately. The shouter is charged
  only for the total actually used; unused maximum balance is never charged.
- Several separate shouts may be active at the same time.

## Using a shout

- Users continue to select their own employee card and place their own orders.
- Opening the existing alcoholic-drinks category first presents two choices:
  `Use a shout` or `Buy normally`.
- Choosing `Use a shout` shows active shouts so the user explicitly selects the
  shouter to use.
- Eligible drinks selected through that shout cost $0 to the recipient only
  while the selected shout has enough remaining balance for the full normal
  drink price.
- Normal purchase remains available at all times and charges the recipient as
  usual.

## Records and safety

- Use a separate shout-use ledger rather than rewriting ordinary drink orders.
- Every shout-paid drink retains its normal price, drink/item identity,
  recipient, timestamp, selected shout, and shouter.
- Stock, recipient ordering history, reporting, and billing retain the normal
  drink record. The shouter's balance increases by the total price of drinks
  used from their shout when it ends.
- A shout automatically ends once expired or when it cannot pay for the
  cheapest eligible alcoholic drink.
- The exact existing alcoholic-drinks category name must be identified from
  current menu data before implementation; no category name is guessed.

## Billing export

- Keep the existing Tick Transfer worksheet layout unchanged; shout use must
  not be converted into the recipient's normal price ticks.
- Put a `Beer Shouts` worksheet first in the generated workbook, before `Tick
  Transfer` and `Cycle Snapshot`, so the committee sees it immediately.
- The worksheet heading explains that its charges must be added to the Master
  workbook.
- Its rows contain only `Date/time ended`, `Shouter`, `Amount used`, and
  `Notes`; Notes is `Beer shout`.
- The reason a shout ended is retained internally for audit/history but is not
  included in the committee export.

## Employee-selection information

- When shouts are active, show a subtle notification with either one shouter's
  name, remaining balance, and remaining time, or the count/total availability
  for several shouts and the next expiry.
- Tapping the notification shows active shout details without interrupting card
  selection.
- Include an information card with two plain-language sections:
  `Want to shout?` explains choosing a card, opening ordering, tapping Start a
  beer shout, and setting amount/duration. `Want a free drink?` explains
  choosing a card, opening Alcoholic drinks, using a shout, selecting a shout,
  and selecting a drink.

## Related but separate safeguard

- Add confirmation for unusually large normal purchase quantities as a separate
  ordering-safety feature after the beer shout feature is complete.

## Verification

- Test overlapping active shouts, explicit shout selection, normal purchase,
  expiry, early end, insufficient remaining balance, stock reduction, and
  recipient/shouter records.
- Test that a failed/duplicate checkout cannot consume a shout twice.
- Test the employee-selection notification and information card at Surface Go
  dimensions before release.
