import { describe, expect, it } from '@rstest/core';
import {
  LINK_ARGS,
  LOCKFILE_MISMATCH,
  LOCKFILE_ONLY_ARGS,
  lockfileMismatch,
} from '../src/lockfile-repair.ts';

const ran = (code: number, stdout: string, stderr = '') =>
  ({ kind: 'ran', output: { code, stdout, stderr } }) as const;

describe('lockfile repair rules: unit tests generated from this BDD description: Given the output of a pnpm install, When the rules read it, Then a failed install that names a lockfile that does not match the manifests is a mismatch, in stdout or in stderr (LKR-01), an install that passed, a failure with another text and a command that never ran are no mismatch (LKR-02, LKR-03), and the two commands are the argument arrays that pnpm lists, offline and with no script (LKR-04)', () => {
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

  it('[LKR-04] the commands are offline, run no script and name no word that pnpm install does not list (valid)', () => {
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
