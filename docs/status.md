# OPBS status

Last updated: 2026-12-08

Use this file to resume work in a fresh session: it is the durable state, not
the chat. Update it after each approved commit.

## Snapshot

- Branch: `main`
- HEAD: `a37b8a1` plus the 1.5.0 release commit
- Version: `1.5.0` in `package.json`; preparing `v1.5.0` (latest release
  `v1.4.1`)
- Working tree: the 1.5.0 release prep; otherwise only the pre-existing
  untracked `release-1.0/`

## Done

- Renderer i18n extraction complete (one area per commit).
- Main-process i18n extraction complete (`0d9d7f3`): separate
  `src/main/i18n/` catalog because `tsconfig.main.json` pins `rootDir`.
- Durable workflow files: `AGENTS.md`, `docs/status.md`,
  `scripts/check-i18n-keys.mjs`, `opencode.jsonc`, `npm run verify`.
- Issue #13 fix (`bef55f3`): backup jobs with a negative `partitionIndex`
  (the v1.3.0 "Partition -1" unallocated-space entry) are rejected before any
  I/O, and `encodeBlockIndexEntry` names the cause instead of a bare
  `RangeError`. Regression tests cover the job guard, the encoder, and the
  disk-enumerator filter.
- Logs UX (`e1b2d36`): the Logs page shows the log directory and offers
  Open folder / Save log, backed by `get-log-dir`, `open-log-folder` and
  `save-log-file` IPC. Save copies the whole log, not just the displayed 2000
  lines.
- Issue #12 hardening (`09c40c3`): browse sessions are capped at one parsed
  filesystem (`BrowseSessionCache`), because an NTFS session holds the whole
  MFT; heap/rss are logged on browse open/close for future reports.
- Cancel/launch race and crash visibility (`70c458e`): a job cancelled before
  elevation no longer prompts for UAC or spawns a no-op helper, and renderer /
  child process deaths plus unresponsive windows are now logged.
- Explorer drive menu (`8dff05c`): while an image is mounted, the drive context
  menu offers "Unmount OPBS image drive" (plain registry verb, no shell
  extension); `--unmount-drive` is routed to the running app and checked
  against the real mounts.
- Email notifications (`e853d78`): SMTP settings under Settings ->
  Notifications with a test button; email follows the success/failure toggles
  alongside toasts and the webhook; the SMTP password is encrypted at rest.
  `nodemailer` is the only new dependency.
- Version bumped to `1.3.1` (`eff95e9`) and then `1.4.0` for the release that
  includes the two features above.
- Issue #14 fix (`9596e8f`): disk model/serial are compared in the same
  27-character form the image header stores, in the incremental-base check,
  automatic base selection and the same-disk restore guard.
- Released `1.4.1` (`bdc9592`) with the #14 fix.
- Reporter (kelper/Martin) confirmed 1.4.1 fixed their restore crash; no code
  change was made for it beyond the 1.4.1 hardening.
- German translation complete (`1a42d6b`…`a37b8a1`): `de` added to both
  language models, the full main-process catalog (72/72), all 1860 renderer
  keys, a language-picker option, and catalog tests that check key coverage,
  `{placeholder}` parity and non-empty values. `AGENTS.md` now allows
  reviewed translations to ship; English remains the base and fallback.

## Verification (current)

- `npm run verify` passes at `a37b8a1` (typechecks, lint, build, i18n unit
  tests, GUI click-through, key coverage).
- Key coverage: renderer 1860/1860, main 72/72 — zero missing, zero unused.
- German catalog tests also assert full key coverage and `{placeholder}`
  parity against English.
- Full unit suite was green before the German work (1740 passed, 18 skipped);
  the new German tests pass individually and `verify` is green.

## Next

- Releasing `v1.5.0` (German UI); awaiting explicit release approval.
- Slow-backup report (kelper/Martin): OPBS 30+ min vs Macrium 5'46" for
  ~94 GB images. Waiting for the 1.4.1 `Timing:` lines to see the bottleneck;
  parity + consistency are ~5 min of it, the capture pipeline is the rest.
- Update the winget manifests to the released version (installer SHA-256
  available from the release assets) and open the winget-pkgs PR.

## Decisions worth not re-litigating

- In-house i18n with stable keys and `{name}` interpolation; English is the
  complete base catalog and the fallback for every language.
- German is the first translation and is complete; `AppLanguage` is
  `'system' | 'en' | 'de'` and defaults to `'system'`.
- The main process has a separate catalog; do not import the renderer catalog
  there.
- CLI output, logs, engine warning/data strings, and internal activity labels
  stay English.
- One component/concern per commit, with the full gate run before approval.
- The product must keep: no kernel driver, opt-in read-only image protection,
  and unsigned builds.
