/**
 * Shared BitLocker recovery-password validation (platform independent, no
 * imports — safe for the Linux backend and the disk enumerator's module graph).
 */

/**
 * Validate + canonicalise a recovery password: 48 digits in 8 groups of 6,
 * no all-zero group (Microsoft reserves `000000`), joined with dashes.
 * Accepts dashed, space-separated or contiguous input. Anything else —
 * including injection attempts — is rejected before it can reach a process.
 */
export function validateRecoveryPassword(
  raw: string
): { ok: true; normalized: string } | { ok: false; error: string } {
  const stripped = String(raw ?? '').trim();
  if (!stripped) {
    return { ok: false, error: 'Enter the 48-digit BitLocker recovery password.' };
  }
  const digits = stripped.replace(/[-\s]/g, '');
  if (!/^\d{48}$/.test(digits)) {
    return {
      ok: false,
      error: 'A BitLocker recovery password is 48 digits (8 groups of 6, e.g. 123456-234567-...).'
    };
  }
  const groups = digits.match(/\d{6}/g)!;
  if (groups.some((g) => g === '000000')) {
    return {
      ok: false,
      error: 'Invalid recovery password: group "000000" is never valid.'
    };
  }
  return { ok: true, normalized: groups.join('-') };
}
