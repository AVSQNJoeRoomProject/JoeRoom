# Beginner Release Publishing Guide Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the permanent JoeRoom guidebook teach a complete beginner how to publish any future remote update safely.

**Architecture:** The Markdown guidebook is the source of truth. Its release section will contain a version-neutral, step-by-step PowerShell and GitHub workflow. `scripts/build-guidebook-docx.py` will retain command blocks while regenerating the permanent DOCX and PDF copies from the same Markdown source.

**Tech Stack:** Markdown, PowerShell command examples, Python (`python-docx`, ReportLab), GitHub Actions.

## Global Constraints

- Never prescribe a fixed next release number; use `<new-version>` and patch/minor/major examples.
- Never instruct `git add .`, force-push, reset, or manual public-release uploads.
- Do not include credentials, installed database files, backups, OAuth files, or `backend/database/` in a commit.
- Retain Markdown, DOCX, and PDF guidebook copies in the repository.
- The private JoeRoom repository is the source; public JoeRoom-Releases contains compiled release assets only.

---

### Task 1: Rewrite the source-of-truth release walkthrough

**Files:**
- Modify: `docs/07 - JoeRoom Complete Guidebook.md`
- Modify: `docs/04 - Developer Guide.md`

**Consumes:** The existing remote-update workflow and publishing configuration.

**Produces:** A standalone version-neutral release section that tells a beginner where to open PowerShell, what each command does, when to use it, and how to check GitHub Actions.

- [ ] **Step 1: Replace the high-level release reminder with a labelled walkthrough**

Add a `Publishing a JoeRoom update — follow these steps exactly` section before the troubleshooting section. Include explicit subheadings for: choosing a release number, opening PowerShell in the source folder, saving normal source work, creating the version/tag, triggering the cloud build, checking the public assets, and recovering from a failure.

- [ ] **Step 2: Include generic safe commands and explanations**

Use this version command exactly:

```powershell
npm version <new-version> -m "Release %s"
git push origin main --follow-tags
```

Explain that the reader replaces `<new-version>` once with a chosen version such as `1.0.3`, `1.1.0`, or `2.0.0`; `npm version` updates both version files, commits them, and creates the matching tag.

- [ ] **Step 3: State how to choose source files**

Show `git status`, then explicit `git add path\to\file` commands. Explain that the list changes for every release and must match only the intentional work; state that `backend/database/` must never be added.

- [ ] **Step 4: Add a concise cross-reference in the Developer Guide**

Point maintainers to the complete guidebook's release walkthrough as the primary newcomer-facing procedure.

- [ ] **Step 5: Review the rendered Markdown text**

Run a targeted search for stale fixed-version publishing commands, `git add .`, and incorrect manual-tag instructions. Confirm the new section contains all acceptance criteria from the design.

### Task 2: Preserve commands in permanent offline copies

**Files:**
- Modify: `scripts/build-guidebook-docx.py`
- Regenerate: `docs/07 - JoeRoom Complete Guidebook.docx`
- Regenerate: `docs/07 - JoeRoom Complete Guidebook.pdf`

**Consumes:** The revised Markdown guidebook.

**Produces:** DOCX and PDF copies that retain command blocks distinctly enough for accurate copy/reference rather than silently omitting them.

- [ ] **Step 1: Update the generator's fenced-code handling**

Track entry and exit from Markdown fenced code blocks. Create monospace paragraphs for each command line in the DOCX and PDF output instead of skipping them.

- [ ] **Step 2: Regenerate both permanent offline formats**

Run the guidebook builder using the bundled workspace Python dependencies.

- [ ] **Step 3: Inspect output content and layout**

Render the DOCX to page images where LibreOffice is available, visually inspect them, and verify the PDF text contains the command examples and version placeholder. If rendering is unavailable, record the limitation and perform structural DOCX/PDF checks instead.

### Task 3: Record and verify the documentation maintenance update

**Files:**
- Modify: `DEVELOPMENT_HISTORY.md`

**Consumes:** The revised source and offline guidebook artifacts.

**Produces:** An accurate maintenance record stating what changed and the validation actually performed.

- [ ] **Step 1: Add a concise guidebook-maintenance record**

Describe the version-neutral release walkthrough, beginner safety guidance, synchronized offline copies, and actual verification.

- [ ] **Step 2: Verify the intended repository diff**

Run `git diff --check` and `git status --short`. Confirm that no credentials, database files, generated installer/build folders, or unrelated local data are included.

- [ ] **Step 3: Commit only after user direction**

Stage only the revised guidebook source, generator, DOCX, PDF, Developer Guide, and history entry. Do not stage `backend/database/` or the separately pending application-version correction unless the user explicitly asks to combine it.
