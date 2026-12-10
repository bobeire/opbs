# OPBS — working agreement

OPBS (Open Pickle Backup System) is an Electron + React disk-imaging and backup
tool for Windows. It ships unsigned builds, uses an opt-in read-only image
protection system, and has no kernel driver. Treat every change as potentially
destructive: backups and restores are the product.

This file is loaded into every OpenCode session. Follow it before any other
habit, and restate its invariants at the start of a new task.

## Approval gates — never without explicit approval

Do **not** commit, tag, push, publish, or release without an explicit approval
in the same conversation that names:

- the scope (files/commits),
- the version,
- the tag (or "no tag"),
- the target branch,
- and the release/commit notes.

If any of those is missing, ask. "Looks good" is not approval for a release.
Never echo a password. Read `D:\mrpass.txt` only when a task genuinely needs it.

## Invariants

- No kernel driver.
- Image protection is opt-in and read-only (never prunes, unlocks, or repairs).
- Builds remain unsigned; do not add signing steps.
- The renderer is English-first. English text and behavior must stay
  byte-for-byte identical when extracting strings.
- Ship no unreviewed translations: English stays the complete base catalog and
  the fallback for every other language. German is the first translation and
  ships area by area.
- Keep these English: product names, CLI flags, env vars, file extensions,
  disk/partition terms, error codes, logs, CLI output, and engine warning/data
  strings.
- Do not modify `release-1.0/` or other user-owned artifacts unless asked.

## Before requesting commit approval

Run the full gate and paste the output:

```sh
npm run verify
```

`verify` runs, in order: main typecheck, renderer/tests typecheck, lint, build,
the i18n unit tests, the GUI click-through test, and the i18n key-coverage
checker. A commit that has not run it is not ready.

Also show `git status --short` and the relevant `git diff` so the reviewer can
see exactly what will be committed.

## Work style

- One component or concern per commit; shared components may be grouped.
- Read `docs/status.md` first and keep it current after each commit.
- Show diffs, not summaries. No diff, no commit.
- Prefer dedicated tools over shell; do not chain shell commands with `;` or
  noisy banners.
- Stop and ask when a requirement is ambiguous, destructive, or crosses the
  approval gates above.
- Do not "clean up" unrelated files, reformat whole modules, or rewrite history.

## i18n architecture

- Renderer catalog: `src/renderer/lib/i18n/catalog.ts`, helper in
  `src/renderer/lib/i18n/translate.ts`. Keys are `area.thing` with `{name}`
  placeholders.
- Main-process catalog: `src/main/i18n/catalog.ts`, helper in
  `src/main/i18n/index.ts`. Keys are `main.*`. `tsconfig.main.json` pins
  `rootDir` to `src/main`, so the main process cannot import the renderer
  catalog — keep the two catalogs separate.
- `AppLanguage` is
  `'system' | 'en' | 'de' | 'es' | 'zh' | 'fr' | 'pt' | 'ja' | 'pl' | 'ga'`,
  default `'system'`. English is the base catalog; German, Spanish,
  Simplified Chinese, French, Portuguese (Brazil), Japanese and Polish are
  complete and Irish is in progress (`catalog.<code>.ts` in both processes),
  and a missing key falls back to English. `setMainLanguage()` applies the
  saved preference at startup and on settings changes; changing it rebuilds
  the native menu via `buildAppMenu()`.
- Preserve special glyphs byte-for-byte: `“ ”`, `—`, `–`, `·`, `…`, `→`, and
  leading-space continuation fragments.
- Exempt literals: product names, paths, protocols, CLI/env/code tokens, file
  extensions, CSS/markup values, and internal activity labels that only feed
  logs/metadata.
- `scripts/check-i18n-keys.mjs` must report zero missing and zero unused keys
  for both catalogs.

## Useful commands

| Command | Purpose |
| --- | --- |
| `npm run verify` | Full pre-commit gate (see above) |
| `npm run lint` | ESLint over `src` |
| `npm run build` | Codec + main + preload + renderer |
| `npx vitest run` | Full test suite |
| `npm run test:e2e` | Integration tests only |
| `node scripts/check-i18n-keys.mjs` | i18n key coverage only |
| `npx tsc --noEmit -p tsconfig.main.json` | Main-process typecheck |

## Git hygiene

- Start on a clean tree; check `git status` before and after.
- Use a worktree for risky experiments so a bad change cannot touch `main`.
- Never rewrite published history or force-push without explicit approval.
- `git diff --check` may print CRLF warnings; those are expected, not errors.
