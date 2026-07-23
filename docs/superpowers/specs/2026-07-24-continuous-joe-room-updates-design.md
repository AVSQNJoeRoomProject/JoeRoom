# Continuous Joe Room Updates design

## Purpose

Keep a staff-facing record of each installer release while development is in
progress. The installed app must show simple, useful change notes under the
heading **Joe Room Update** without exposing technical debugging or internal
development details.

## Source and authoring workflow

`DEVELOPMENT_HISTORY.md` remains the project handover and the source for
release-note context. It gains a clearly marked, structured **Unreleased Joe
Room Update** section.

When a user-visible change is completed during development, add a short entry
to that section at the same time as its development-history entry:

- `major`: a meaningful new workflow or feature; rendered as a prominent title
  and short supporting text.
- `minor`: a staff-visible UI/UX improvement or worthwhile behavioural change;
  rendered as one concise sentence.

Do not include refactors, test-only work, diagnostic work, internal error
handling, or bugs found and resolved before users could experience them. A
user-visible UI/UX change is included even if it is small.

The update content is written by a developer, not inferred from arbitrary
technical prose. This keeps the staff wording accurate and avoids exposing
implementation detail.

## Release flow

`npm run dist` runs a small release-note preparation step before packaging.
The step reads the current Unreleased Joe Room Update entries and the version
in root `package.json`, then creates a bundled frontend release-note snapshot
for that installer. The snapshot includes the local build date.

The release-note preparation step must not access the installed JoeRoom
database, Gmail files, or any committee data. It only reads project source
files and writes a generated frontend source asset in the checkout.

After a successful installer rollout, the developer archives the Unreleased
entries in the development history under the released version and starts an
empty Unreleased section for the next development cycle. This deliberate
archive step prevents an unsuccessful `npm run dist` attempt from falsely
recording a release.

## App display

The employee-selection button and dialog are renamed **Joe Room Update**.
The dialog shows the newest installer release first and retains the two prior
release snapshots (three releases total) beneath it.

For each release:

- Date and application version appear together.
- Each major entry uses the existing large title/card style with optional short
  staff-facing bullets.
- Minor entries appear below the main update as compact one-line sentences.
- A release with no major entry can contain only compact minor entries.

The dialog remains offline and read-only. It makes no backend calls and has no
effect on ordering, billing, inventory, employees, backups, or settings.

## Validation

Tests will cover conversion of structured Unreleased entries into a versioned
snapshot, ordering newest release first, major/minor display rules, exclusion
of empty sections, and the dialog heading. The frontend production build will
verify that the generated note asset is bundled successfully.
