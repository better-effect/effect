import { describe, expect, it } from '@rstest/core';
import { err, run } from '@better-effect/kernel';
import { StateError, valueOp } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { SAMPLE_MAIN_CLONE, SAMPLE_RUN, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';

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
    ...rest,
    git: {
      worktrees: [OWN_TREE, DETACHED],
      marks: OWN_MARK,
      statuses: { [SCRATCH]: ['?? merge.txt'] },
      diffCached: PATCH,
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

describe('finish scratch worktrees: unit tests generated from this BDD description. Given a scratch worktree that the run made, listed, left detached and without a process, which holds changes. When the order ends. Then the changes are saved as a patch in the run folder, read back, and only then the worktree is removed with force, and an event names the patch. Given any doubt, such as no listing, a branch, a process, an ignored work file, unpushed commits, another run, a failed save or a failed git step. Then the worktree is kept with its reason, nothing is forced and no patch is trusted.', () => {
  it('[FIN-70] a listed detached scratch with changes is saved as a patch in the run folder, read back and then removed with force (valid)', async () => {
    const bench = await finished(dirtySeed());
    expect(await patchOf(bench)).toBe(PATCH);
    expect(forced(bench)).toStrictEqual([[SCRATCH, true]]);
    expect(removals(bench)).toStrictEqual([
      [WORKTREE, false],
      [SCRATCH, true],
    ]);
    expect(eventsOf(bench, 'scratch-patch-saved')).toStrictEqual([
      { path: SCRATCH, patch: `${SAMPLE_RUN_DIR}/${PATCH_FILE}` },
    ]);
    const order = bench.git.calls.map((call) => call.method);
    expect(order.indexOf('stageAll')).toBeLessThan(order.indexOf('diffCached'));
    expect(order.indexOf('diffCached')).toBeLessThan(order.lastIndexOf('removeWorktree'));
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

  it('[FIN-74] a patch that cannot be written keeps the scratch and logs why (exceptional)', async () => {
    const seed = dirtySeed();
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    const failing = {
      ...bench,
      deps: {
        ...bench.deps,
        files: {
          ...bench.deps.files,
          write: (dir: string, name: string, text: string) =>
            name === PATCH_FILE
              ? async () =>
                  Promise.resolve(
                    err(new StateError({ message: 'disk full', file: name, problems: [] })),
                  )
              : bench.deps.files.write(dir, name, text),
        },
      },
    };
    await runFinish(failing);
    expect(forced(bench)).toStrictEqual([]);
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([
      { path: SCRATCH, reason: `the patch of ${SCRATCH} was not saved or not read back` },
    ]);
  });

  it('[FIN-75] a patch that reads back empty keeps the scratch (exceptional)', async () => {
    const seed = dirtySeed();
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    const emptying = {
      ...bench,
      deps: {
        ...bench.deps,
        files: {
          ...bench.deps.files,
          read: (dir: string, name: string) =>
            name === PATCH_FILE ? valueOp('  ') : bench.deps.files.read(dir, name),
        },
      },
    };
    await runFinish(emptying);
    expect(forced(bench)).toStrictEqual([]);
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([
      { path: SCRATCH, reason: `the patch of ${SCRATCH} was not saved or not read back` },
    ]);
  });

  it('[FIN-76] a staging or a diff that fails keeps the scratch and logs why (exceptional)', async () => {
    for (const method of ['stageAll', 'diffCached'] as const) {
      const seed = dirtySeed();
      const bench = finishBench(seed);
      await prepareFiles(bench, seed);
      bench.git.failNext(method, 'broken');
      await runFinish(bench);
      expect(forced(bench), method).toStrictEqual([]);
      expect(eventsOf(bench, 'scratch-kept'), method).toHaveLength(1);
      expect(await patchOf(bench), method).toBeUndefined();
    }
  });

  it('[FIN-77] a diff that is empty keeps the scratch although the status listed a file (exceptional)', async () => {
    const bench = await finished(dirtySeed({ diffCached: '' }));
    expect(forced(bench)).toStrictEqual([]);
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([
      { path: SCRATCH, reason: `the changes of ${SCRATCH} give an empty patch` },
    ]);
  });
});
