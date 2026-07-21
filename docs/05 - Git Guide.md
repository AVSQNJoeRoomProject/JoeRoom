# JoeRoom Git Guide — Technical Administrator Only

Committee members do not need Git to run JoeRoom, install a beta, take orders, create a backup, or move to another PC. Use the installed app and the [Committee Handbook](00%20-%20Committee%20Handbook.md).

Use this guide only if you are the person responsible for changing the source code and pushing it to the shared GitHub repository.

## Safe everyday workflow

From the project root:

```powershell
git status
git pull
git status
```

Resolve unexpected changes before editing. Do not begin work by discarding files you do not recognise.

After testing your intended changes:

```powershell
git add <intended-file-or-folder>
git status
git commit -m "Brief description of the change"
git push
```

Prefer adding specific files over `git add .` so a local database, OAuth client file, backup, or unrelated work is not accidentally included. Quote a file path that contains spaces, for example `git add "docs/00 - Committee Handbook.md"`.

## Before every push

1. Run `git status`.
2. Confirm no secrets or local data are listed.
3. Confirm the relevant tests have passed.
4. Confirm user-facing guides match the behaviour.
5. Push normally with `git push`.

## Never commit these

- Gmail OAuth client JSON or token files
- `.env` files, passwords, PINs, API keys, or SMTP credentials
- `backend/database/JoeRoom.db` and backup ZIP/database files
- `node_modules`, `venv`, installer build output, or test cache folders

The `.gitignore` helps, but it is not a substitute for reviewing `git status`.

## If something goes wrong

- View recent commits: `git log --oneline`
- View unstaged changes: `git diff`
- Ask the technical administrator before using `git restore`, `reset`, `rebase`, or force-push.

Do not use `git push --force` on the shared JoeRoom repository.
