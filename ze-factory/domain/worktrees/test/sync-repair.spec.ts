import { describe, expect, it } from '@rstest/core';
import { LOCKFILE } from '../src/lockfile-repair.ts';
import {
  SYNC_ARGS,
  SYNC_MISMATCH,
  SYNC_STEP_MS,
  repairedOnly,
  repairedPaths,
  syncMismatch,
  tsconfigPath,
} from '../src/sync-repair.ts';

const ran = (code: number, stdout: string, stderr = '') =>
  ({ kind: 'ran', output: { code, stdout, stderr } }) as const;

describe('sync repair rules: unit tests generated from this BDD description: Given the output of an nx command and the lines of a git status, When the rules read them, Then a failed command that prints that the workspace is out of sync is a mismatch, in stdout or in stderr (SYR-01), a command that passed, a failure with another text and a command that never ran are no mismatch (SYR-02, SYR-03), a status of only the root lockfile and tsconfig files that are tracked is the repaired state and any other status is not (SYR-04, SYR-05), the repaired paths are the tracked lockfile and tsconfig paths of a status and no other path (SYR-06), the tsconfig rule finds tsconfig files of any folder only (SYR-07), and the sync command is an argument array of nx with a time limit of 5 minutes (SYR-08)', () => {
  it('[SYR-01] the out-of-sync text in stdout or in stderr of a failed command is a mismatch (valid)', () => {
    expect(syncMismatch(ran(1, ` NX   ${SYNC_MISMATCH}\n`))).toBe(true);
    expect(syncMismatch(ran(1, '', ` NX   ${SYNC_MISMATCH}\n`))).toBe(true);
  });

  it('[SYR-02] a command that exits 0 and a failure with another text are no mismatch (invalid)', () => {
    expect(syncMismatch(ran(0, SYNC_MISMATCH))).toBe(false);
    expect(syncMismatch(ran(1, ' NX   Cannot find project'))).toBe(false);
    expect(syncMismatch(ran(1, ''))).toBe(false);
  });

  it('[SYR-03] a command that never ran is no mismatch (exceptional)', () => {
    expect(syncMismatch({ kind: 'error', text: SYNC_MISMATCH })).toBe(false);
  });

  it('[SYR-04] a status of only the lockfile and tsconfig files, in any column, is the repaired state (valid)', () => {
    expect(repairedOnly([` M ${LOCKFILE}`])).toBe(true);
    expect(repairedOnly([`M  ${LOCKFILE}`, `MM ${LOCKFILE}`])).toBe(true);
    expect(repairedOnly([' M tsconfig.json', ' M packages/x/tsconfig.lib.json'])).toBe(true);
    expect(repairedOnly([` M ${LOCKFILE}`, ' M packages/x/tsconfig.json'])).toBe(true);
  });

  it('[SYR-05] an empty status, one more path, a path that only ends like the lockfile, a lockfile of a folder and an untracked file are not the repaired state (invalid, exceptional)', () => {
    expect(repairedOnly([])).toBe(false);
    expect(repairedOnly([` M ${LOCKFILE}`, ' M src/a.ts'])).toBe(false);
    expect(repairedOnly([` M ${LOCKFILE}`, ' M tsconfig.json', ' M package.json'])).toBe(false);
    expect(repairedOnly([` M old-${LOCKFILE}`])).toBe(false);
    expect(repairedOnly([` M packages/x/${LOCKFILE}`])).toBe(false);
    expect(repairedOnly([`?? ${LOCKFILE}.bak`])).toBe(false);
    expect(repairedOnly(['?? packages/x/tsconfig.json'])).toBe(false);
  });

  it('[SYR-06] the repaired paths of a status are its tracked root lockfile and tsconfig paths, and nothing else (valid, invalid, exceptional)', () => {
    const status = [
      ` M ${LOCKFILE}`,
      ' M packages/x/tsconfig.json',
      '?? packages/y/tsconfig.json',
      ' M src/a.ts',
      ` M packages/x/${LOCKFILE}`,
      ' M tsconfig.ts',
    ];
    expect(repairedPaths(status)).toStrictEqual([LOCKFILE, 'packages/x/tsconfig.json']);
    expect(repairedPaths([])).toStrictEqual([]);
    expect(repairedPaths([' M src/a.ts'])).toStrictEqual([]);
  });

  it('[SYR-07] the tsconfig rule finds tsconfig files of any folder and no other file (valid, invalid)', () => {
    for (const name of ['tsconfig.json', 'a/tsconfig.lib.json', 'a/tsconfig.spec.json']) {
      expect(tsconfigPath(name)).toBe(true);
    }
    for (const name of ['tsconfig.ts', 'a/tsconfig', 'a/my-tsconfig.json', 'package.json']) {
      expect(tsconfigPath(name)).toBe(false);
    }
  });

  it('[SYR-08] the sync command is the nx sync argument array with a limit of 5 minutes (valid)', () => {
    expect(SYNC_ARGS).toStrictEqual(['nx', 'sync']);
    expect(SYNC_STEP_MS).toBe(300_000);
  });
});
