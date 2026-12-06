# OPBS status

Last updated: 2026-12-06

Use this file to resume work in a fresh session: it is the durable state, not
the chat. Update it after each approved commit.

## Snapshot

- Branch: `main`
- HEAD: `0d9d7f3` — `i18n(main): extract native UI strings into a main-process catalog`
- Version: `1.3.0` (`v1.3.0` already published)
- Working tree: clean except the pre-existing untracked `release-1.0/`
- `main` is 12 commits ahead of `origin/main` and 36 ahead of `origin/master`;
  nothing has been pushed from this work line.

## Done

- Bug fixes committed in `9e6289c`:
  backup defaults, partition picks preserved, bogus partition `-1` removed,
  quit confirmation while an operation is running.
- Renderer i18n extraction complete (`9e6289c`…`2188c29`), one area per commit:
  repositories/config/home/backup/restore/browse/schedules/settings and shared
  components, ending with the app shell and remaining inline labels.
- Main-process i18n extraction complete (`0d9d7f3`):
  new `src/main/i18n/` catalog + `t()`; quit dialog, About window, app menu,
  settings import/export dialog titles, interactive and scheduled notifications,
  headless verify notifications, and Explorer verb labels now resolve through it.
- Main language follows the saved `language` preference at startup and on
  settings update/import; the native menu rebuilds when it changes.
- Durable workflow files added: `AGENTS.md`, `docs/status.md`,
  `scripts/check-i18n-keys.mjs`, `opencode.jsonc`, `npm run verify`.

## Verification (current)

- `npm run verify` is the gate: typechecks, lint, build, i18n unit tests,
  GUI click-through, and key coverage.
- Key coverage: renderer 1841/1841, main 68/68 — zero missing, zero unused.
- `gui-click` passes and leaves the app alive.

## Next

- No i18n work is pending. Renderer and main are both English-first complete.
- Await explicit approval before any push, tag, or release.
- Known open logistics: the winget-pkgs PR has not been opened; the
  `release-1.0/` directory is intentionally untouched.

## Decisions worth not re-litigating

- In-house i18n with stable keys and `{name}` interpolation; English is the
  complete base catalog.
- `AppLanguage` stays `'system' | 'en'` and defaults to `'system'`.
- The main process has a separate catalog because `tsconfig.main.json` pins
  `rootDir` to `src/main`; do not try to import the renderer catalog there.
- CLI output, logs, engine warning/data strings, and internal activity labels
  stay English.
- One component/concern per commit, with the full gate run before approval.
- The product must keep: no kernel driver, opt-in read-only image protection,
  and unsigned builds.
