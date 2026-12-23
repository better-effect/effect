import { describe, expect, it } from '@rstest/core';
import {
  LINK_ARGS,
  LOCKFILE,
  LOCKFILE_MISMATCH,
  LOCKFILE_ONLY_ARGS,
  lockfileMismatch,
  lockfileOnly,
} from '../src/lockfile-repair.ts';

const ran = (code: number, stdout: string, stderr = '') =>
  ({ kind: 'ran', output: { code, stdout, stderr } }) as const;

describe('lockfile repair rules: unit tests generated from this BDD description: Given the output of a pnpm install and the lines of a git status, When the rules read them, Then a failed install that names a lockfile that does not match the manifests is a mismatch, in stdout or in stderr (LKR-01), an install that passed, a failure with another text and a command that never ran are no mismatch (LKR-02, LKR-03), a status of only the lockfile is the repaired state and any other status is not (LKR-04, LKR-05), and the two commands are the argument arrays that pnpm lists, offline and with no script (LKR-06)', () => {
  it('[LKR-01] both codes in stdout or in stderr of a failed install are a mismatch (valid)', () => {
    for (const code of LOCKFILE_MISMATCH) {
      expect(lockfileMismatch(ran(1, `Error: ${code}`))).toBe(true);
      expect(lockfileMismatch(ran(1, '', `Error: ${code}`))).toBe(true);
    }
  });

  it('[LKR-02] an install that exits 0 and a failure with another text are no mismatch (invalid)', () => {
    expect(lockfileMismatch(ran(0, 'ERR_PNPM_OUTDATED_LOCKFILE'))).toBe(false);
    expect(lockfileMismatch(ran(1, 'ERR_PNPM_FETCH_404'))).toBe(false);
    expect(lockfileMismatch(ran(1, ''))).toBe(false);
  });

  it('[LKR-03] a command that never ran is no mismatch (exceptional)', () => {
    expect(lockfileMismatch({ kind: 'error', text: 'ERR_PNPM_OUTDATED_LOCKFILE' })).toBe(false);
  });

  it('[LKR-04] a status of only the lockfile, in any column, is the repaired state (valid)', () => {
    expect(lockfileOnly([` M ${LOCKFILE}`])).toBe(true);
    expect(lockfileOnly([`M  ${LOCKFILE}`, `MM ${LOCKFILE}`])).toBe(true);
  });

  it('[LKR-05] an empty status, another file, a path that only ends like the lockfile and a lockfile of a folder are not the repaired state (invalid, exceptional)', () => {
    expect(lockfileOnly([])).toBe(false);
    expect(lockfileOnly([` M ${LOCKFILE}`, ' M src/a.ts'])).toBe(false);
    expect(lockfileOnly([` M old-${LOCKFILE}`])).toBe(false);
    expect(lockfileOnly([` M packages/x/${LOCKFILE}`])).toBe(false);
    expect(lockfileOnly([`?? ${LOCKFILE}.bak`])).toBe(false);
  });

  it('[LKR-06] the commands are offline, run no script and name no word that pnpm install does not list (valid)', () => {
    expect(LOCKFILE_ONLY_ARGS).toStrictEqual([
      'install',
      '--lockfile-only',
      '--offline',
      '--ignore-scripts',
    ]);
    expect(LINK_ARGS).toStrictEqual([
      'install',
      '--frozen-lockfile',
      '--offline',
      '--ignore-scripts',
    ]);
    expect(LOCKFILE_ONLY_ARGS.includes('--no-offline')).toBe(false);
  });
});
