# Surface update notes design

## Purpose

Give everyone using the Surface Go a simple way to see what changed in recent
JoeRoom updates without interrupting ordering or exposing technical details.

## Experience

- Add a small `What's new` button to the employee/card-selection screen.
- The button is visible to everyone and never opens automatically.
- Tapping it opens a touch-friendly, easy-to-close view.
- The view shows the newest entry first, followed by a few previous entries.
- Every entry has a release date and short plain-English bullet points.
- The main view does not show technical version numbers.

## Content policy

- Keep the newest four staff-facing update entries: the latest update plus
  three previous updates.
- Add an entry only for meaningful changes that staff or committee members can
  notice, such as a workflow fix, a new feature, or a useful usability change.
- Do not include minor internal cleanup, developer-only wording, secrets,
  implementation details, or unverified work.
- The date is the date the update is released to the Surface, not the date a
  developer first changed code on a home or work PC.
- `DEVELOPMENT_HISTORY.md` remains the technical record. The in-app notes are
  a separate, plain-language summary.

## Technical design

- Store the four entries as a small static frontend data list that ships inside
  each installed app update.
- The list works offline and requires no database, login, internet connection,
  or settings change.
- The update-notes view is read-only and must not change employee, order,
  inventory, balance, billing, or backup data.
- When a meaningful staff-facing feature is completed for a future release,
  maintain both the technical history and a draft staff-facing note. Add the
  dated note to the static list when the installer release is prepared.

## Accessibility and Surface requirements

- The button and close action must be easy to tap on a Surface Go 3 with no
  keyboard attached.
- The view must fit a tablet-sized display and use plain, readable wording.
- Closing the view must return the person to card selection without losing any
  current selection or changing the ordering workflow.

## Verification

- Confirm the button is available on the employee/card-selection screen.
- Confirm opening and closing notes leaves the current selection workflow
  unchanged.
- Confirm the newest four entries appear in newest-first order with dates.
- Run the frontend production build and manually check the view at Surface
  Go-sized dimensions before a release.
