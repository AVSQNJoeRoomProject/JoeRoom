# Beginner Release Publishing Guide Design

## Purpose

Turn the JoeRoom guidebook's high-level release reminder into a safe, copy-and-follow procedure for a person with no prior Git, GitHub, PowerShell, Node.js, or release experience.

## Scope

- Replace the current `Safe change and release workflow` and `Publish a remote update` material in the complete guidebook with a version-neutral, numbered procedure.
- Explain where commands are entered: a PowerShell window opened in the private `JoeRoom` source folder.
- Separate the one-time concepts (commit, push, version, tag, GitHub Actions) from the repeatable release checklist.
- Use `<new-version>` as the placeholder, with examples for patch (`1.0.3`), minor (`1.1.0`), and major (`2.0.0`) releases.
- Tell maintainers to choose the appropriate version; never prescribe a future version number.
- Explain that the `git add` file list changes with the actual work. It must be built from `git status`, and `backend/database/` must never be included.
- Include what success looks like in GitHub Actions and the exact three public release assets to confirm.
- Include safe recovery guidance: stop and inspect errors rather than deleting a release, retagging, or guessing.
- Regenerate and retain matching Markdown, DOCX, and PDF guidebook copies in the repository, plus a concise Developer Guide link.

## Procedure design

1. **Before touching anything:** identify the release as patch, minor, or major; create a backup of the device when rollout is near; open PowerShell in the source folder.
2. **Save the ordinary source changes:** run `git status`, inspect only intended changes, add explicit paths, commit with a descriptive message, and push `main`.
3. **Create the release version:** use `npm version <new-version> -m "Release %s"`. Explain that this safely updates both version files, commits the version, and creates the matching `v<new-version>` tag.
4. **Start the remote build:** push `main` and the generated tag with `git push origin main --follow-tags`; explain that this automatically starts the GitHub Actions workflow.
5. **Confirm publishing:** use the GitHub UI, wait for a green workflow, and confirm installer, blockmap, and `latest.yml` in the public compiled-release repository.
6. **Install safely:** explain manual bridge installs for old builds and normal in-app update checks for already updater-enabled builds.

## Safety and validation

- The guide will state that an installed app never needs Node.js, npm, Git, or the private source checkout.
- It will never show `git add .`, force-push, reset, or a hard-coded future release number.
- It will distinguish the source-change commit from the automatic version commit so the reader understands why there are two commits.
- The DOCX/PDF generator will be updated if needed to preserve command blocks, then the outputs will be regenerated and visually checked where the local renderer permits.

## Acceptance criteria

Someone unfamiliar with development can follow the release section without being told separately:

- where to open the command window;
- how to choose and enter a future version;
- why the added files are not always the same;
- how to trigger the build without running `npm run dist` locally;
- how to know that the public update is complete; and
- what to do when the workflow is red.
