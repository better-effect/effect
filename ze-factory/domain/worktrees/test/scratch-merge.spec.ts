import { createHash } from 'node:crypto';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit, rawLine } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { endRunnerMerge, recordMerge, scratchMergeOf } from '../src/scratch-merge.ts';
import type { ScratchMerge } from '../src/scratch-merge.ts';

const PATH = '/main/.worktrees/scratch/run/red-1-scratch';
const HEAD = 'b'.repeat(40);
const MERGE_HEAD = 'c'.repeat(40);
const RAW = rawLine({ path: 'x.txt' });
const FINGERPRINT = createHash('sha256').update(RAW).digest('hex');
const RECORD: ScratchMerge = { head: HEAD, mergeHead: MERGE_HEAD, fingerprint: FINGERPRINT };

function world(patch: Parameters<typeof fakeGit>[0] = {}): ReturnType<typeof fakeGit> {
  return fakeGit({
    heads: { [PATH]: HEAD },
    operations: { [PATH]: 'MERGE_HEAD' },
    gitFiles: { [`${PATH}::MERGE_HEAD`]: `${MERGE_HEAD}\n` },
    rawCached: RAW,
    ...patch,
  });
}

function calls(git: ReturnType<typeof fakeGit>, method: string): number {
  return git.calls.filter((call) => call.method === method).length;
}

describe('scratch merge of the runner: unit tests generated from this BDD description. Given a scratch worktree where the runner started a merge, When the runner records the merge and later ends it, Then the record holds the head, the merge head and a fingerprint of all files (SMG-01), a scratch with no merge or a git step that fails gives no record (SMG-02, SMG-03), a record is read from text only when its three fields are text (SMG-04), a merge whose head, merge head and files are as recorded is aborted once inside the lock (SMG-05), a merge that differs in any of them, another operation, a git folder that is not trusted and a git error keep the scratch with a reason (SMG-06, SMG-07), and a scratch with no operation needs no abort (SMG-08)', () => {
  it('[SMG-01] a merge in progress gives a record with the head, the merge head and the fingerprint of the staged files, and the stage copy is dropped (valid)', async () => {
    const git = world();
    expect(valueOf(await recordMerge(git, PATH)({}))).toStrictEqual(RECORD);
    expect(calls(git, 'stageCopy')).toBe(1);
    expect(calls(git, 'dropStage')).toBe(1);
  });

  it('[SMG-02] a scratch with no merge in progress gives no record and touches no file (invalid)', async () => {
    const git = world({ operations: {} });
    expect(valueOf(await recordMerge(git, PATH)({}))).toBeUndefined();
    expect(calls(git, 'stageCopy')).toBe(0);
    const rebase = world({ operations: { [PATH]: 'rebase-merge' } });
    expect(valueOf(await recordMerge(rebase, PATH)({}))).toBeUndefined();
  });

  it('[SMG-03] a head, a merge head file, a stage copy or a raw diff that cannot be read gives no record (exceptional)', async () => {
    for (const method of ['head', 'stageCopy', 'diffCachedRaw', 'operationIn'] as const) {
      const git = world();
      git.failNext(method, 'broken');
      expect(valueOf(await recordMerge(git, PATH)({})), method).toBeUndefined();
    }
    const blank = world({ gitFiles: { [`${PATH}::MERGE_HEAD`]: '\n' } });
    expect(valueOf(await recordMerge(blank, PATH)({}))).toBeUndefined();
    const missing = world({ gitFiles: {} });
    expect(valueOf(await recordMerge(missing, PATH)({}))).toBeUndefined();
  });

  it('[SMG-04] a record is read only when head, merge head and fingerprint are text (valid, invalid)', () => {
    expect(scratchMergeOf(RECORD)).toStrictEqual(RECORD);
    expect(scratchMergeOf({ ...RECORD, extra: 1 })).toStrictEqual(RECORD);
    expect(scratchMergeOf({ head: HEAD, mergeHead: MERGE_HEAD })).toBeUndefined();
    expect(scratchMergeOf({ ...RECORD, head: 1 })).toBeUndefined();
    expect(scratchMergeOf('text')).toBeUndefined();
    expect(scratchMergeOf(null)).toBeUndefined();
    expect(scratchMergeOf(undefined)).toBeUndefined();
  });

  it('[SMG-05] a merge that is as the runner left it is aborted once, inside the lock (valid)', async () => {
    const git = world();
    const lock = serialLock();
    let locked = 0;
    const counting = {
      run: <A, E>(work: Parameters<typeof lock.run<A, E>>[0]) => {
        locked += 1;
        return lock.run(work);
      },
    };
    const ended = valueOf(
      await endRunnerMerge(git, { path: PATH, merge: RECORD, lock: counting })({}),
    );
    expect(ended).toStrictEqual({ kind: 'aborted', mergeHead: MERGE_HEAD });
    expect(git.calls.filter((call) => call.method === 'abortMerge')).toHaveLength(1);
    expect(locked).toBe(1);
    const again = valueOf(
      await endRunnerMerge(git, { path: PATH, merge: RECORD, lock: undefined })({}),
    );
    expect(again).toStrictEqual({ kind: 'none' });
    expect(git.calls.filter((call) => call.method === 'abortMerge')).toHaveLength(1);
  });

  it('[SMG-06] a head, a merge head or a file that differs from the record keeps the merge, and nothing is aborted (invalid)', async () => {
    const cases: readonly {
      readonly record: ScratchMerge;
      readonly git: Parameters<typeof fakeGit>[0];
      readonly reason: string;
    }[] = [
      {
        record: { ...RECORD, head: 'd'.repeat(40) },
        git: {},
        reason: `the head of ${PATH} is not the head that the runner merged`,
      },
      {
        record: { ...RECORD, mergeHead: 'e'.repeat(40) },
        git: {},
        reason: `the merge in ${PATH} is not the merge that the runner started`,
      },
      {
        record: RECORD,
        git: { rawCached: rawLine({ path: 'x.txt', newSha: 'c'.repeat(40) }) },
        reason: `a file of ${PATH} is not as the merge of the runner left it`,
      },
      {
        record: RECORD,
        git: { rawCached: `${RAW}${rawLine({ path: 'new.txt', status: 'A' })}` },
        reason: `a file of ${PATH} is not as the merge of the runner left it`,
      },
    ];
    for (const item of cases) {
      const git = world(item.git);
      const ended = valueOf(
        await endRunnerMerge(git, { path: PATH, merge: item.record, lock: undefined })({}),
      );
      expect(ended, item.reason).toStrictEqual({ kind: 'kept', reason: item.reason });
      expect(calls(git, 'abortMerge'), item.reason).toBe(0);
    }
  });

  it('[SMG-07] another operation, a git folder that is not trusted, an operation state that cannot be read and a refused abort keep the scratch (invalid, exceptional)', async () => {
    const other = world({ operations: { [PATH]: 'rebase-apply' } });
    expect(
      valueOf(await endRunnerMerge(other, { path: PATH, merge: RECORD, lock: undefined })({})),
    ).toStrictEqual({ kind: 'kept', reason: 'another operation is in progress in it' });
    const forged = world({ admins: { [PATH]: null } });
    expect(
      valueOf(await endRunnerMerge(forged, { path: PATH, merge: RECORD, lock: undefined })({})),
    ).toStrictEqual({
      kind: 'kept',
      reason: `the git folder of ${PATH} is not the one that the main clone lists for it`,
    });
    const unread = world();
    unread.failNext('operationIn', 'broken');
    expect(
      valueOf(await endRunnerMerge(unread, { path: PATH, merge: RECORD, lock: undefined })({})),
    ).toStrictEqual({
      kind: 'kept',
      reason: 'its operation state cannot be read: broken',
    });
    const refused = world();
    refused.failNext('abortMerge', 'index.lock exists');
    expect(
      valueOf(await endRunnerMerge(refused, { path: PATH, merge: RECORD, lock: undefined })({})),
    ).toStrictEqual({
      kind: 'kept',
      reason: `the merge in ${PATH} was not aborted: index.lock exists`,
    });
  });

  it('[SMG-08] a scratch with no operation in progress needs no abort and no file is read (valid)', async () => {
    const git = world({ operations: {} });
    expect(
      valueOf(await endRunnerMerge(git, { path: PATH, merge: RECORD, lock: undefined })({})),
    ).toStrictEqual({ kind: 'none' });
    expect(calls(git, 'abortMerge')).toBe(0);
    expect(calls(git, 'stageCopy')).toBe(0);
  });
});
