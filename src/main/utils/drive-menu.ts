import { t } from '../i18n';
import { applyAssociationEntries, type AssociatorResult, type RegEntry } from './file-associations';
import { execReg, type RegRunner } from './registry';

/**
 * Explorer's drive context menu entry that unmounts an OPBS image drive.
 *
 * A plain registry verb, like the image-file verbs: no shell extension DLL to
 * sign or register. It is written while a mount is active and removed again
 * when the last one is gone, so it only exists when there is something it can
 * act on. The click handler still checks the drive letter, because the verb
 * lives under the shared Drive class and therefore shows on every drive.
 */
export const DRIVE_VERB_KEY = 'Drive\\shell\\OPBSUnmount';

/** Registry entries for the drive context menu. Writer-safe for tests. */
export function collectDriveMenuEntries(execPath: string): RegEntry[] {
  const exe = `"${execPath}"`;
  return [
    { key: DRIVE_VERB_KEY, default: t('main.shell.unmountDriveVerb') },
    { key: `${DRIVE_VERB_KEY}\\command`, default: `${exe} --unmount-drive "%1"` }
  ];
}

/** Add the drive menu verb to the user registry. */
export function registerDriveMenu(
  execPath = process.execPath,
  run: RegRunner = execReg
): AssociatorResult {
  return applyAssociationEntries(collectDriveMenuEntries(execPath), run);
}

/**
 * Remove the drive menu verb. Best-effort: the key is usually absent (app
 * start, no mount) and a nonzero exit then just means "nothing to remove".
 */
export function unregisterDriveMenu(run: RegRunner = execReg): boolean {
  const { status } = run(['delete', `HKCU\\Software\\Classes\\${DRIVE_VERB_KEY}`, '/f']);
  return status === 0;
}

/**
 * Parse `--unmount-drive "Z:\"` (what Explorer substitutes for `%1`) into
 * `Z:`. Returns null when the flag is absent or the argument is not a drive.
 */
export function parseUnmountDriveArg(argv: string[]): string | null {
  const index = argv.indexOf('--unmount-drive');
  if (index === -1) return null;
  const value = argv[index + 1];
  if (!value) return null;
  const match = /^([A-Za-z]):/.exec(value);
  return match ? `${match[1].toUpperCase()}:` : null;
}
