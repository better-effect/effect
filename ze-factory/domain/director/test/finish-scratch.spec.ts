import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { SerialLock } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { SAMPLE_MAIN_CLONE, SAMPLE_RUN, SAMPLE_RUN_DIR, rawLine } from '@better-effect/zf-testkit';

const SCRATCH_ROOT = `${SAMPLE_MAIN_CLONE}/.worktrees/scratch/${SAMPLE_RUN.replaceAll('/', '-')}`;
const SCRATCH = `${SCRATCH_ROOT}/red-review-7-scratch`;
const LIST_FILE = `${SAMPLE_RUN_DIR}/scratch-worktrees.jsonl`;
const PATCH_FILE = 'scratch-red-review-7-scratch.patch';
const PATCH = 'diff --git a/merge.txt b/merge.txt\nnew file mode 100644\n+one\n';
const OWN_MARK = { [WORKTREE]: SAMPLE_RUN, [SCRATCH]: SAMPLE_RUN };
const OWN_TREE = { path: WORKTREE, head: 'a'.repeat(40), branch: 'issue-3562' };
const DETACHED = { path: SCRATCH, head: 'b'.repeat(40), branch: undefined };

function listLine(path: string): string {
  return `${JSON.stringify({ path, ref: 'issue-branch' })}\n`;
}

function dirtySeed(
  patch: Partial<NonNullable<FinishSeed['git']>> = {},
  rest: FinishSeed = {},
): FinishSeed {
  return {
    state: 'plan',
    effects: [],
    result: { outcome: 'completed', releaseReason: 'done' },
    texts: { [LIST_FILE]: listLine(SCRATCH) },
    patchText: PATCH,
    ...rest,
    git: {
      worktrees: [OWN_TREE, DETACHED],
      marks: OWN_MARK,
      statuses: { [SCRATCH]: ['?? merge.txt'] },
      ...patch,
    },
  };
}

async function finished(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  await runFinish(bench);
  return bench;
}

function removals(bench: FinishBench): readonly (readonly unknown[])[] {
  return bench.git.calls
    .filter((call) => call.method === 'removeWorktree')
    .map((call) => call.args);
}

function forced(bench: FinishBench): readonly (readonly unknown[])[] {
  return removals(bench).filter((args) => args[1] === true);
}

function eventsOf(bench: FinishBench, name: string): readonly unknown[] {
  return bench.log.events.filter((event) => event.event === name).map((event) => event.detail);
}

async function patchOf(bench: FinishBench): Promise<string | undefined> {
  const read = await run(bench.files.runs.read(SAMPLE_RUN_DIR, PATCH_FILE));
  return read.kind === 'ok' ? read.value : undefined;
}

describe('finish scratch worktrees: unit tests generated from this BDD description. Given a scratch worktree that the run made, listed, left detached and without a process, which holds changes. When the order ends. Then the changes are saved as a patch in the run folder, read back, and only then the worktree is removed with force, and an event names the patch. Given a scratch list that is a link or a FIFO (FSW-02), then no scratch is listed. Given any doubt, such as no listing, a branch, a process, an ignored work file, unpushed commits, another run, a failed save or a failed git step. Then the worktree is kept with its reason, nothing is forced and no patch is trusted.', () => {
  it('[FIN-70] a listed detached scratch with changes is saved as a patch in the run folder, read back and then removed with force (valid)', async () => {
    const bench = await finished(dirtySeed());
    expect(await patchOf(bench)).toBe(PATCH);
    expect(forced(bench)).toStrictEqual([[SCRATCH, true]]);
    expect(removals(bench)).toStrictEqual([
      [WORKTREE, false],
      [SCRATCH, true],
    ]);
    expect(eventsOf(bench, 'scratch-patch-saved')).toStrictEqual([
      { path: SCRATCH, patch: `${SAMPLE_RUN_DIR}/${PATCH_FILE}`, base: DETACHED.head },
    ]);
    const based = await run(bench.files.runs.read(SAMPLE_RUN_DIR, `${PATCH_FILE}.base`));
    expect(based).toStrictEqual({ kind: 'ok', value: `${DETACHED.head}\n` });
    const order = bench.git.calls.map((call) => call.method);
    expect(order.indexOf('stageCopy')).toBeLessThan(order.indexOf('writePatch'));
    expect(order.indexOf('checkPatchApplied')).toBeLessThan(order.lastIndexOf('removeWorktree'));
    expect(order.indexOf('operationIn')).toBeLessThan(order.indexOf('stageCopy'));
  });

  it('[FIN-71] a clean listed scratch is removed without force and no patch is written (valid)', async () => {
    const bench = await finished(dirtySeed({ statuses: {} }));
    expect(removals(bench)).toStrictEqual([
      [WORKTREE, false],
      [SCRATCH, false],
    ]);
    expect(await patchOf(bench)).toBeUndefined();
    expect(eventsOf(bench, 'scratch-patch-saved')).toStrictEqual([]);
  });

  it('[FIN-72] a scratch that is not listed by the run, sits on a branch, runs a process, holds an ignored work file, holds unpushed commits, is marked by another run or is named room is kept and never forced (invalid)', async () => {
    const room = `${SCRATCH_ROOT}/room`;
    const cases: readonly {
      readonly name: string;
      readonly seed: FinishSeed;
      readonly kept: string;
    }[] = [
      {
        name: 'not listed',
        seed: dirtySeed({}, { texts: { [LIST_FILE]: listLine('/elsewhere/x') } }),
        kept: SCRATCH,
      },
      { name: 'no list file', seed: dirtySeed({}, { texts: {} }), kept: SCRATCH },
      {
        name: 'branch',
        seed: dirtySeed({ worktrees: [OWN_TREE, { ...DETACHED, branch: 'topic' }] }),
        kept: SCRATCH,
      },
      {
        name: 'process',
        seed: dirtySeed({ processes: { [SCRATCH]: [{ pid: 5, command: 'node server.js' }] } }),
        kept: SCRATCH,
      },
      {
        name: 'ignored work',
        seed: dirtySeed({ ignored: { [SCRATCH]: ['ai-plans/note.md'] } }),
        kept: SCRATCH,
      },
      {
        name: 'unpushed',
        seed: dirtySeed({
          ranges: { [`${SCRATCH} origin/main..HEAD`]: 2 },
          remote: { 'issue-3562': 'c'.repeat(40) },
        }),
        kept: SCRATCH,
      },
      {
        name: 'rebase in progress',
        seed: dirtySeed({ operations: { [SCRATCH]: 'rebase-merge' } }),
        kept: SCRATCH,
      },
      {
        name: 'nested repository',
        seed: dirtySeed({
          rawCached: rawLine({ path: 'nested', status: 'A', oldMode: '000000', newMode: '160000' }),
        }),
        kept: SCRATCH,
      },
      {
        name: 'other run',
        seed: dirtySeed({ marks: { ...OWN_MARK, [SCRATCH]: 'x/y/z@1' } }),
        kept: SCRATCH,
      },
      {
        name: 'room',
        seed: dirtySeed(
          {
            worktrees: [OWN_TREE, { path: room, head: 'b'.repeat(40), branch: undefined }],
            marks: { ...OWN_MARK, [room]: SAMPLE_RUN },
            statuses: { [room]: ['?? merge.txt'] },
          },
          { texts: { [LIST_FILE]: listLine(room) } },
        ),
        kept: room,
      },
    ];
    for (const item of cases) {
      const bench = await finished(item.seed);
      expect(forced(bench), item.name).toStrictEqual([]);
      expect(
        removals(bench).some((args) => args[0] === item.kept),
        item.name,
      ).toBe(false);
      expect(await patchOf(bench), item.name).toBeUndefined();
      expect(eventsOf(bench, 'scratch-patch-saved'), item.name).toStrictEqual([]);
    }
  });

  it('[FIN-73] the own worktree of the run with changes is never saved and forced, even when it is listed as scratch (invalid)', async () => {
    const bench = await finished(
      dirtySeed(
        { statuses: { [WORKTREE]: ['?? merge.txt'] } },
        { texts: { [LIST_FILE]: listLine(WORKTREE) } },
      ),
    );
    expect(forced(bench)).toStrictEqual([]);
    expect(removals(bench).some((args) => args[0] === WORKTREE)).toBe(false);
  });

  it('[FIN-74] a patch that git cannot write keeps the scratch and logs why (exceptional)', async () => {
    const seed = dirtySeed();
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    bench.git.failNext('writePatch', 'disk full');
    await runFinish(bench);
    expect(forced(bench)).toStrictEqual([]);
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([
      { path: SCRATCH, reason: `the patch of ${SCRATCH} cannot be written: disk full` },
    ]);
  });

  it('[FIN-75] a patch file that is empty on disk keeps the scratch (exceptional)', async () => {
    const bench = await finished(dirtySeed({}, { patchText: '  ' }));
    expect(forced(bench)).toStrictEqual([]);
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([
      {
        path: SCRATCH,
        reason: `the patch ${SAMPLE_RUN_DIR}/${PATCH_FILE} of ${SCRATCH} was not saved or not read back`,
      },
    ]);
  });

  it('[FIN-76] a staging, a raw diff or a patch check that fails keeps the scratch and logs why (exceptional)', async () => {
    for (const method of ['stageCopy', 'diffCachedRaw', 'checkPatchApplied'] as const) {
      const seed = dirtySeed();
      const bench = finishBench(seed);
      await prepareFiles(bench, seed);
      bench.git.failNext(method, 'broken');
      await runFinish(bench);
      expect(forced(bench), method).toStrictEqual([]);
      expect(eventsOf(bench, 'scratch-kept'), method).toHaveLength(1);
    }
  });

  it('[FIN-77] a raw diff that is empty keeps the scratch although the status listed a file (exceptional)', async () => {
    const bench = await finished(dirtySeed({ rawCached: '' }));
    expect(forced(bench)).toStrictEqual([]);
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([
      { path: SCRATCH, reason: `the changes of ${SCRATCH} give an empty patch` },
    ]);
  });

  it('[FIN-78] the forced removal runs inside the git lock of the director when the deps carry one (valid)', async () => {
    const seed = dirtySeed();
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    const lock = serialLock();
    const uses: string[] = [];
    const counting: SerialLock = {
      ...lock,
      run: (work) => {
        uses.push(`lock after ${String(bench.git.calls.length)} git calls`);
        return lock.run(work);
      },
    };
    await runFinish({ ...bench, deps: { ...bench.deps, gitLock: counting } });
    expect(forced(bench)).toStrictEqual([[SCRATCH, true]]);
    expect(uses).toHaveLength(1);
  });

  it('[FIN-79] a clean scratch with a rebase or bisect in progress is not removed, not even with the plain remove (invalid)', async () => {
    for (const operation of ['rebase-merge', 'rebase-apply', 'BISECT_LOG']) {
      const bench = await finished(
        dirtySeed({ statuses: {}, operations: { [SCRATCH]: operation } }),
      );
      expect(
        removals(bench).some((args) => args[0] === SCRATCH),
        operation,
      ).toBe(false);
    }
  });

  it('[FIN-84] a clean scratch whose only content is a nested .git path in any letter case is not removed, not even with the plain remove, and a clean one with no such path is (invalid, valid)', async () => {
    const nested = await finished(
      dirtySeed({ statuses: {}, nested: { [SCRATCH]: ['deep/.GIT'] } }),
    );
    expect(removals(nested).some((args) => args[0] === SCRATCH)).toBe(false);
    const searched = nested.git.calls
      .filter((call) => call.method === 'nestedGitPaths')
      .map((call) => call.args[0]);
    expect(searched).toContain(SCRATCH);
    const plain = await finished(dirtySeed({ statuses: {} }));
    expect(removals(plain)).toContainEqual([SCRATCH, false]);
  });

  it('[FIN-85] a nested path search that fails keeps a clean scratch (exceptional)', async () => {
    const seed = dirtySeed({ statuses: {} });
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    bench.git.failNext('nestedGitPaths', 'the search ran out of time');
    bench.git.failNext('nestedGitPaths', 'the search ran out of time');
    await runFinish(bench);
    expect(removals(bench).some((args) => args[0] === SCRATCH)).toBe(false);
  });

  it('[FIN-83] the unpushed check of a scratch compares its head with the remote branch of the order, which is the branch of the worktree record when the pull has another name than issue-<n> (valid, invalid)', async () => {
    const tree = {
      path: WORKTREE,
      name: 'topic-9',
      branch: 'topic-9',
      detached: false,
      scratch: false,
      madeByThisRun: true,
    };
    const ahead = { ranges: { [`${SCRATCH} origin/main..HEAD`]: 2 } };
    const pushed = await finished(
      dirtySeed(
        { ...ahead, statuses: {}, remote: { 'topic-9': DETACHED.head } },
        { run: { worktree: tree, targetBranch: 'topic-9' } },
      ),
    );
    expect(removals(pushed)).toContainEqual([SCRATCH, false]);
    const apart = await finished(
      dirtySeed(
        { ...ahead, statuses: {}, remote: { 'topic-9': 'c'.repeat(40) } },
        { run: { worktree: tree, targetBranch: 'topic-9' } },
      ),
    );
    expect(removals(apart).some((args) => args[0] === SCRATCH)).toBe(false);
    const named = await finished(
      dirtySeed(
        { ...ahead, statuses: {}, remote: { 'issue-3562': DETACHED.head } },
        { run: { worktree: tree, targetBranch: 'topic-9' } },
      ),
    );
    expect(removals(named).some((args) => args[0] === SCRATCH)).toBe(false);
  });

  it('[FIN-103] a scratch whose head is at an old head of a remote branch that moved ahead has no unpushed commit and is removed, because the count runs against the tracking ref of the branch (valid)', async () => {
    const tree = {
      path: WORKTREE,
      name: 'topic-9',
      branch: 'topic-9',
      detached: false,
      scratch: false,
      madeByThisRun: true,
    };
    const moved = await finished(
      dirtySeed(
        {
          statuses: {},
          ranges: { [`${SCRATCH} origin/main..HEAD`]: 2, [`${SCRATCH} origin/topic-9..HEAD`]: 0 },
          remote: { 'topic-9': 'c'.repeat(40), 'refs/remotes/origin/topic-9': DETACHED.head },
        },
        { run: { worktree: tree, targetBranch: 'topic-9' } },
      ),
    );
    expect(removals(moved)).toContainEqual([SCRATCH, false]);
  });

  it('[FSW-01] lines that a model appends to scratch-worktrees.jsonl never make another worktree a scratch: a path outside the scratch root, the main clone, a path with .., broken lines and a path that is no text are ignored, and the real scratch is still saved (exceptional)', async () => {
    const outside = '/elsewhere/worktrees/other-job';
    const climbing = `${SCRATCH_ROOT}/../other-run/red-1-scratch`;
    const foreign = [
      { path: outside, head: 'c'.repeat(40), branch: undefined },
      { path: SAMPLE_MAIN_CLONE, head: 'd'.repeat(40), branch: undefined },
      { path: climbing, head: 'e'.repeat(40), branch: undefined },
    ];
    const listed = [
      listLine(SCRATCH),
      listLine(outside),
      listLine(SAMPLE_MAIN_CLONE),
      listLine(climbing),
      'not json\n',
      `${JSON.stringify({ path: 7 })}\n`,
      `${JSON.stringify({ ref: 'no path' })}\n`,
    ].join('');
    const bench = await finished(
      dirtySeed(
        {
          worktrees: [OWN_TREE, DETACHED, ...foreign],
          statuses: {
            [SCRATCH]: ['?? merge.txt'],
            [outside]: ['?? x.txt'],
            [SAMPLE_MAIN_CLONE]: ['?? y.txt'],
            [climbing]: ['?? z.txt'],
          },
          marks: { ...OWN_MARK, [outside]: SAMPLE_RUN, [climbing]: SAMPLE_RUN },
        },
        { texts: { [LIST_FILE]: listed } },
      ),
    );
    expect(forced(bench)).toStrictEqual([[SCRATCH, true]]);
    expect(removals(bench)).toStrictEqual([
      [WORKTREE, false],
      [SCRATCH, true],
    ]);
    expect(await patchOf(bench)).toBe(PATCH);
  });

  it('[FSW-02] a scratch list that a model replaced with a link or a FIFO lists nothing: the scratch with changes is kept and never forced, and the finish does not hang (exceptional)', async () => {
    for (const kind of ['link', 'fifo'] as const) {
      const bench = await finished(dirtySeed({}, { special: { [LIST_FILE]: kind } }));
      expect(forced(bench)).toStrictEqual([]);
      expect(removals(bench)).toStrictEqual([[WORKTREE, false]]);
      expect(await patchOf(bench)).toBeUndefined();
    }
  });
});
