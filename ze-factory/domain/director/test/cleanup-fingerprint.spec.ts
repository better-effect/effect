import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { StateError } from '@better-effect/zf-model';
import type { WorktreeEntry } from '@better-effect/zf-ports';
import { fakeGit } from '@better-effect/zf-testkit';
import { fingerprintOf } from '../src/cleanup-fingerprint.ts';

const PATH = '/main/.worktrees/red-12';
const ADMIN = '/main/.git/worktrees/red-12';
const ENTRY: WorktreeEntry = { path: PATH, head: 'a'.repeat(40), branch: undefined };

function times(
  seen: Readonly<Record<string, number | undefined>>,
): (dir: string, name: string) => Op<number | undefined, StateError> {
  return (dir, name) =>
    op<{ errors: StateError }>('modified-at')(async () => Promise.resolve(seen[`${dir}/${name}`]));
}

function failing(): (dir: string, name: string) => Op<number | undefined, StateError> {
  return () =>
    op<{ errors: StateError }>('modified-at-fails')(async (task) =>
      Promise.resolve(task.fail(new StateError({ message: 'no stat', file: ADMIN, problems: [] }))),
    );
}

async function printOf(
  seen: Readonly<Record<string, number | undefined>>,
  admins: Readonly<Record<string, string | null>> = { [PATH]: ADMIN },
  entry: WorktreeEntry = ENTRY,
): Promise<string | undefined> {
  const result = await run(
    fingerprintOf({ git: fakeGit({ admins }), modifiedAt: times(seen) }, entry),
  );
  return result.kind === 'ok' ? result.value : 'defect';
}

describe('cleanup fingerprint: unit tests generated from this BDD description: Given a worktree that the main clone lists with a head, When the cleanup pass asks for its cheap fingerprint, Then the fingerprint holds the head, the branch and the change times of HEAD, the index and the run mark in its git folder, so a moved head, a new index or a new run mark gives another fingerprint, and a worktree whose git folder is not known, whose HEAD time cannot be read or whose time read fails gives no fingerprint, so that it is examined in full (ADCK-01 to ADCK-04)', () => {
  const seen = { [`${ADMIN}/HEAD`]: 10, [`${ADMIN}/index`]: 20, [`${ADMIN}/run-id`]: 30 };

  it('[ADCK-01] the same head and the same times give the same fingerprint, and each change gives another one (valid)', async () => {
    const first = await printOf(seen);
    expect(first).toBe(`${'a'.repeat(40)}||10|20|30`);
    expect(await printOf(seen)).toBe(first);
    expect(await printOf({ ...seen, [`${ADMIN}/index`]: 21 })).not.toBe(first);
    expect(await printOf({ ...seen, [`${ADMIN}/run-id`]: 31 })).not.toBe(first);
    expect(await printOf({ ...seen, [`${ADMIN}/HEAD`]: 11 })).not.toBe(first);
    expect(await printOf(seen, { [PATH]: ADMIN }, { ...ENTRY, head: 'b'.repeat(40) })).not.toBe(
      first,
    );
  });

  it('[ADCK-02] a file that does not exist other than HEAD counts as none (valid)', async () => {
    expect(await printOf({ [`${ADMIN}/HEAD`]: 10 })).toBe(`${'a'.repeat(40)}||10|none|none`);
  });

  it('[ADCK-03] a git folder that the main clone does not know gives no fingerprint (invalid)', async () => {
    expect(await printOf(seen, { [PATH]: null })).toBeUndefined();
  });

  it('[ADCK-04] a HEAD time that cannot be read and a read that fails give no fingerprint (exceptional)', async () => {
    expect(await printOf({ [`${ADMIN}/index`]: 20 })).toBeUndefined();
    const result = await run(
      fingerprintOf({ git: fakeGit({ admins: { [PATH]: ADMIN } }), modifiedAt: failing() }, ENTRY),
    );
    expect(result.kind === 'ok' ? result.value : 'defect').toBeUndefined();
  });
});
