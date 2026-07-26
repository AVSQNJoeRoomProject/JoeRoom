# Grouped Surface Update Notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Display one tidy release card per date in `What's new`, with compact update sections inside it.

**Architecture:** Keep `SURFACE_UPDATE_NOTES` unchanged as individual dated entries. Update the dialog only: derive date groups at render time, then render one card per group and a divider between entries in that group.

**Tech Stack:** React 18, Tailwind CSS, Jest/CRACO.

## Global Constraints

- Preserve offline static data and all existing dialog close/accessibility behavior.
- Do not change note content, dates, backend/database/login/settings, employee/order/billing data, or release status.
- The four 22 July 2026 entries must display under one date heading, in their existing order.

---

### Task 1: Group and render release entries

**Files:**
- Modify: `frontend/src/components/SurfaceUpdateNotesDialog.jsx`
- Modify: `frontend/src/components/SurfaceUpdateNotesDialog.test.js`

**Interfaces:**
- Consumes: `SURFACE_UPDATE_NOTES` with `{ releasedOn, title, bullets }`.
- Produces: one displayed release card per distinct `releasedOn` value.

- [ ] **Step 1: Write the failing render test**

Extend the dialog test to render it open and assert exactly one occurrence of
`22 July 2026`, while retaining assertions that all four titles are visible.

```javascript
expect(openContainer.textContent.match(/22 July 2026/g)).toHaveLength(1);
expect(openContainer.textContent).toContain("A clearer cart while ordering");
expect(openContainer.textContent).toContain("Safer card and menu clean-up for the committee");
expect(openContainer.textContent).toContain("More flexible billing dates");
expect(openContainer.textContent).toContain("Easier ordering on the Surface Go");
```

- [ ] **Step 2: Verify RED**

Run from `frontend/` with the bundled Node/CRACO command used by the existing
tests. Expected: FAIL because the current dialog renders the date four times.

- [ ] **Step 3: Implement grouping**

Add a `groupNotesByReleaseDate(notes)` helper in the dialog module:

```javascript
const groupNotesByReleaseDate = (notes) => notes.reduce((groups, note) => {
  const existing = groups.find((group) => group.releasedOn === note.releasedOn);
  if (existing) existing.notes.push(note);
  else groups.push({ releasedOn: note.releasedOn, notes: [note] });
  return groups;
}, []);
```

Render each group as one bordered card: date once, then each note title and
bullets, with `border-t border-slate-200 pt-5` before every note after the
first. Keep both existing close controls unchanged.

- [ ] **Step 4: Verify GREEN and build**

Run the focused dialog/data tests and production frontend build. Expected:
tests pass and build compiles successfully.

- [ ] **Step 5: Commit**

```powershell
git add frontend/src/components/SurfaceUpdateNotesDialog.jsx frontend/src/components/SurfaceUpdateNotesDialog.test.js
git commit -m "Group Surface update notes by release"
```

### Task 2: Record the verified layout change

**Files:**
- Modify: `DEVELOPMENT_HISTORY.md`

- [ ] **Step 1: Add a technical history entry**

Record that same-date notes are grouped into one release card, that no note
data or workflows changed, and the actual focused test/build results.

- [ ] **Step 2: Inspect and commit**

```powershell
git diff --check
git add DEVELOPMENT_HISTORY.md
git commit -m "Document grouped update notes"
```
