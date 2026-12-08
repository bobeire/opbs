# Contributing to OPBS

Thanks for helping. OPBS is a disk-imaging and backup tool: a wrong change can
destroy someone's data, so changes to capture, restore, clone or image-format
code get extra scrutiny. Small, focused contributions are welcome.

## Reporting a bug

Open an issue with:

- the OPBS version and Windows version,
- what you did, what happened and what you expected,
- the log - the Logs page has **Open folder** and **Save log** buttons,
- for restore/crash problems, the Windows Event Viewer entry and any
  `recovery-restore-*.log` from the logs folder.

Please do not paste passwords or passphrases into an issue.

## Development setup

Requirements: Windows, Node.js 20+, npm.

```sh
npm install
npm run dev          # app + renderer with hot reload
npm run verify       # the full pre-commit gate
```

The native addon (`src/native`) is prebuilt in the working tree. Rebuild it
with `npm run build:native` only if you change it (needs the Visual Studio
C++ build tools).

## Before opening a pull request

1. Branch from the current `main`:
   `git switch -c fix/short-description origin/main`
2. Keep one concern per commit and write a descriptive commit message.
3. Add tests for behavior changes. Disk, image-format and restore changes
   without tests will not be merged.
4. Run `npm run verify`. It runs the main-process typecheck, the
   renderer/tests typecheck, ESLint, the build, the i18n unit tests, the GUI
   click-through test and the i18n key-coverage check. If you cannot run the
   GUI test on your machine, say so in the pull request and run the rest.

Never commit `release-1.0/`, build output, or secrets.

## UI text and translations

User-facing text lives in the i18n catalogs:

- `src/renderer/lib/i18n/catalog.ts` - English, the base catalog.
- `src/main/i18n/catalog.ts` - English for the native/main-process UI.
- `catalog.de.ts` in both folders - German. Missing keys fall back to English.

Add new English keys as `area.thing` with `{name}` placeholders. If you add a
translation, keep every `{placeholder}` identical - a unit test checks parity.
Logs, CLI output and error codes stay English.

## Commits and sign-off

The repository requires a Developer Certificate of Origin sign-off:

```sh
git commit -s
```

Use your own name and email as the commit author. Contributions are licensed
under GPL-3.0-only, the same license as the project.

## Pull requests

- Describe what changed, why, how you tested it, and reference the issue
  (`Fixes #123`).
- Merging uses squash or rebase, so keep the history clean and the branch
  up to date (`git rebase origin/main`).
- A maintainer reviews destructive or imaging-related changes carefully;
  expect questions and please be patient.

## Security

Report security problems privately to the maintainer instead of opening a
public issue with exploit details.
