# Grouped Surface update notes design

## Purpose

Make the Surface `What's new` view easier to scan when several improvements
were released on the same day.

## Experience

- Show one release card for each release date, newest date first.
- Display the date once at the top of its release card.
- Show each update under that date as a compact titled section with its existing
  plain-English bullet points.
- Separate updates within the same release with a light divider rather than
  large repeated cards.
- Keep the existing close controls, touch-friendly sizing, offline behavior,
  and read-only data safety.

## Data and safety

- The static frontend data remains the source of truth and continues to contain
  individual update entries with release dates.
- The display groups entries that share the same date; it does not change,
  create, delete, or re-date any note.
- The current 22 July 2026 entries therefore appear inside one release card.
- A future installer release will naturally create a new card when its dated
  entry is added.

## Verification

- Confirm the four 22 July entries show under one date heading.
- Confirm each title and bullet list remains visible in its original order.
- Confirm entries with a later date appear in a card above earlier releases.
- Run focused frontend tests and the production build, then check the dialog at
  Surface Go-sized dimensions before a release.
