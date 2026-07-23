# Surface Update Notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let anyone at the Surface Go see the four most recent, dated, plain-English JoeRoom updates without disrupting card selection or ordering.

**Architecture:** Keep notes in a small version-controlled frontend data list so they work offline and never read or write the database. A self-contained dialog displays that list; `EmployeeSelect` only owns whether it is open.

**Tech Stack:** React 18, Tailwind CSS, lucide-react, Create React App/CRACO test runner.

## Global Constraints

- Show the button only on employee/card selection; never open notes automatically.
- Use up to four staff-facing entries, newest first, each with an explicit `YYYY-MM-DD` release date and plain-English bullets.
- Release dates are when the tested installer is installed on the Surface, not a source-code date. Set them during release preparation.
- Work offline with no database, backend, login, settings, or internet; do not affect employee, order, inventory, balance, billing, or backup data.
- Make all controls touch-friendly on a keyboard-free Surface Go 3. Closing notes leaves card selection unchanged.
- Exclude technical version numbers, developer-only details, credentials, unverified work, and minor internal cleanup.
- On completion, update `DEVELOPMENT_HISTORY.md` with the purpose, safety impact, and checks actually run.

---

## File structure

- Create `frontend/src/data/surfaceUpdateNotes.js`: the static, offline list and four-entry/newest-first enforcement.
- Create `frontend/src/data/surfaceUpdateNotes.test.js`: checks date format, readable content, order, and limit.
- Create `frontend/src/components/SurfaceUpdateNotesDialog.jsx`: touch-friendly, read-only display.
- Modify `frontend/src/pages/EmployeeSelect.js`: button and local open/close state only.
- Modify `DEVELOPMENT_HISTORY.md`: accurate technical record after verification.

### Task 1: Create the offline update-notes list and its test

**Files:**
- Create: `frontend/src/data/surfaceUpdateNotes.js`
- Create: `frontend/src/data/surfaceUpdateNotes.test.js`

**Interfaces:**
- Produces: `SURFACE_UPDATE_NOTES`, an array of at most four `{ releasedOn: string, title: string, bullets: string[] }` objects, newest first.
- Consumed by: `frontend/src/components/SurfaceUpdateNotesDialog.jsx`.

- [ ] **Step 1: Write the failing data test**

Create `frontend/src/data/surfaceUpdateNotes.test.js`:

```javascript
import { SURFACE_UPDATE_NOTES } from "./surfaceUpdateNotes";

describe("SURFACE_UPDATE_NOTES", () => {
  it("ships no more than four dated entries in newest-first order", () => {
    expect(SURFACE_UPDATE_NOTES.length).toBeGreaterThan(0);
    expect(SURFACE_UPDATE_NOTES.length).toBeLessThanOrEqual(4);

    SURFACE_UPDATE_NOTES.forEach((entry, index) => {
      expect(entry.releasedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.title.trim().length).toBeGreaterThan(0);
      expect(entry.bullets.length).toBeGreaterThan(0);
      entry.bullets.forEach((bullet) => expect(bullet.trim().length).toBeGreaterThan(0));

      if (index > 0) {
        expect(entry.releasedOn <= SURFACE_UPDATE_NOTES[index - 1].releasedOn).toBe(true);
      }
    });
  });
});
```

- [ ] **Step 2: Verify the test fails before the data exists**

Run from `frontend/`:

```powershell
$env:CI = "true"; npm test -- --watchAll=false --runInBand surfaceUpdateNotes.test.js
```

Expected: FAIL because `./surfaceUpdateNotes` does not exist.

- [ ] **Step 3: Add the static data module**

Create `frontend/src/data/surfaceUpdateNotes.js`:

```javascript
const ALL_SURFACE_UPDATE_NOTES = [
  {
    releasedOn: "2026-07-XX",
    title: "What's new is now available",
    bullets: [
      "Use the What's new button on this screen to see recent JoeRoom improvements.",
      "The notes work without internet and never interrupt an order.",
    ],
  },
  {
    releasedOn: "2026-07-XX",
    title: "A clearer cart while ordering",
    bullets: [
      "Your cart remains easy to find while you choose food and drinks.",
      "The cart shows the number of items and current total.",
    ],
  },
  {
    releasedOn: "2026-07-XX",
    title: "Safer card and menu clean-up for the committee",
    bullets: [
      "The committee can remove unused archived test or duplicate cards and menu items.",
      "Records that are needed for orders or billing stay protected.",
    ],
  },
  {
    releasedOn: "2026-07-XX",
    title: "More flexible billing dates",
    bullets: [
      "The committee can label a billing cycle with its real start and end dates.",
      "Purchases remain protected while a billing cycle is prepared.",
    ],
  },
];

export const SURFACE_UPDATE_NOTES = [...ALL_SURFACE_UPDATE_NOTES]
  .sort((left, right) => right.releasedOn.localeCompare(left.releasedOn))
  .slice(0, 4);
```

At release preparation, replace every `2026-07-XX` with the real calendar date the corresponding tested installer was installed on the Surface. Do not ship invalid dates. If an earlier improvement was never released, remove it instead of inventing a date. Keep only the four newest released entries.

- [ ] **Step 4: Verify the data test passes**

Run from `frontend/`:

```powershell
$env:CI = "true"; npm test -- --watchAll=false --runInBand surfaceUpdateNotes.test.js
```

Expected: PASS after every release date is valid.

- [ ] **Step 5: Commit the data and test**

```powershell
git add frontend/src/data/surfaceUpdateNotes.js frontend/src/data/surfaceUpdateNotes.test.js
git commit -m "Add offline Surface update notes data"
```

### Task 2: Build the touch-friendly, read-only notes display

**Files:**
- Create: `frontend/src/components/SurfaceUpdateNotesDialog.jsx`
- Modify: `frontend/src/pages/EmployeeSelect.js:1-16`, `:30-65`, `:250-280`, and the existing modal area after the card directory.

**Interfaces:**
- Consumes: `SURFACE_UPDATE_NOTES` from the data module.
- Produces: `SurfaceUpdateNotesDialog({ open: boolean, onClose: () => void })`.
- Consumed by: `EmployeeSelect` with local `showUpdateNotes` state.

- [ ] **Step 1: Create the dialog component**

Create `frontend/src/components/SurfaceUpdateNotesDialog.jsx`:

```javascript
import { Newspaper, X } from "lucide-react";
import { SURFACE_UPDATE_NOTES } from "../data/surfaceUpdateNotes";

export default function SurfaceUpdateNotesDialog({ open, onClose }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="surface-update-notes-title">
      <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-8">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-blue-100 text-blue-700"><Newspaper className="h-6 w-6" /></div>
            <div>
              <h2 id="surface-update-notes-title" className="text-2xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>What's new</h2>
              <p className="mt-1 text-sm text-slate-600">Recent improvements to JoeRoom</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="flex h-12 min-w-12 items-center justify-center rounded-2xl border border-slate-300 bg-white text-slate-700" aria-label="Close update notes"><X className="h-6 w-6" /></button>
        </div>
        <div className="space-y-4">
          {SURFACE_UPDATE_NOTES.map((note) => (
            <article key={`${note.releasedOn}-${note.title}`} className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <p className="text-sm font-semibold text-blue-700">{new Date(`${note.releasedOn}T00:00:00`).toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric" })}</p>
              <h3 className="mt-1 text-lg font-bold text-slate-900">{note.title}</h3>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-base leading-6 text-slate-700">{note.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}</ul>
            </article>
          ))}
        </div>
        <button type="button" onClick={onClose} className="mt-6 h-14 w-full rounded-2xl bg-slate-800 text-lg font-bold text-white">Close</button>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Add the optional button and local state**

In `frontend/src/pages/EmployeeSelect.js`:

1. Add `Newspaper` to the lucide import and import `SurfaceUpdateNotesDialog` from `../components/SurfaceUpdateNotesDialog`.
2. Add this alongside existing modal state:

```javascript
const [showUpdateNotes, setShowUpdateNotes] = useState(false);
```

3. Add this button before `Share feedback` in the welcome action group:

```javascript
<button data-testid="open-update-notes-btn" type="button" onClick={() => setShowUpdateNotes(true)} className="flex h-14 items-center justify-center gap-3 rounded-2xl border-2 border-blue-200 bg-white px-5 text-base font-bold text-blue-800 shadow-sm transition hover:bg-blue-50 active:scale-95">
  <Newspaper className="h-6 w-6" />
  What's new
</button>
```

4. Mount this immediately before the existing blacklisted modal:

```javascript
<SurfaceUpdateNotesDialog open={showUpdateNotes} onClose={() => setShowUpdateNotes(false)} />
```

It must not call Axios, local storage, `loadEmployees`, `selectEmployee`, or `navigate`.

- [ ] **Step 3: Run frontend checks**

Run from `frontend/`:

```powershell
$env:CI = "true"; npm test -- --watchAll=false --runInBand surfaceUpdateNotes.test.js
npm run build
```

Expected: test PASS and production build succeeds.

- [ ] **Step 4: Manually verify at Surface Go size**

At a 1024-by-720 viewport or on the target Surface Go 3, confirm:

1. The button is visible but does not open by itself.
2. Tapping it shows up to four readable dated cards, newest first.
3. Both the X and the large Close button return to unchanged card selection.
4. Search, card selection, and starting an order still work after closing it.
5. Opening/closing notes makes no network request.

- [ ] **Step 5: Commit the dialog and screen integration**

```powershell
git add frontend/src/components/SurfaceUpdateNotesDialog.jsx frontend/src/pages/EmployeeSelect.js
git commit -m "Add Surface update notes dialog"
```

### Task 3: Record and verify the completed feature

**Files:**
- Modify: `DEVELOPMENT_HISTORY.md` under `# 2. Chronological Development Timeline`.

**Interfaces:**
- Consumes: final release dates and real test/build/manual-check results.
- Produces: a technical history entry separate from the staff-facing notes.

- [ ] **Step 1: Add the verified history entry**

Add a dated `Surface update notes` section explaining: the optional employee-selection button, four offline read-only notes, no impact on data/workflows, and the exact checks that actually passed. Use the Surface installer date, not a development date. Do not state that it is released until it has been installed and smoke-tested on the Surface.

- [ ] **Step 2: Repeat final verification and inspect the change set**

Run:

```powershell
Set-Location frontend
$env:CI = "true"; npm test -- --watchAll=false --runInBand surfaceUpdateNotes.test.js
npm run build
Set-Location ..
git diff --check
git status --short
git diff -- DEVELOPMENT_HISTORY.md frontend/src/data/surfaceUpdateNotes.js frontend/src/components/SurfaceUpdateNotesDialog.jsx frontend/src/pages/EmployeeSelect.js
```

Expected: tests and build succeed, no whitespace errors, and only the planned source/test/history files are changed; no database, backup, build, installer, credential, or environment file is staged.

- [ ] **Step 3: Commit the verified history record**

```powershell
git add DEVELOPMENT_HISTORY.md
git commit -m "Document Surface update notes"
```

### Task 4: Package only when the user explicitly requests a release

**Files:**
- Modify: `frontend/src/data/surfaceUpdateNotes.js` only if final release dates need setting.

- [ ] **Step 1: Finalise dates at installer release time**

Before packaging, insert the actual calendar date of Surface installation for the newest note and real prior installation dates for any previous notes. Delete any note that was never released rather than inventing its date, then keep the newest four entries.

- [ ] **Step 2: Re-run the Task 2 checks after finalising dates**

Expected: the data test and production build pass with valid newest-first dates.

- [ ] **Step 3: Package and replace the Surface app only after explicit approval**

Use the established packaging workflow only when requested, preserve the existing installed app as a rollback point, and smoke-test the installer on the Surface before calling the update released.
