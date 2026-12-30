import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import type { FinishRequest } from '../src/finish-types.ts';
import { SAMPLE_MAIN_CLONE, SAMPLE_RUN, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';

const SCRATCH_ROOT = `${SAMPLE_MAIN_CLONE}/.worktrees/scratch/${SAMPLE_RUN.replaceAll('/', '-')}`;
const FIRST = `${SCRATCH_ROOT}/red-3562-scratch`;
const SECOND = `${SCRATCH_ROOT}/red-3562-scratch-2`;
const LIST_FILE = `${SAMPLE_RUN_DIR}/scratch-worktrees.jsonl`;
const PATCH_FILE = 'scratch-red-3562-scratch.patch';
const PATCH = 'diff --git a/merge.txt b/merge.txt\nnew file mode 100644\n+one\n';
const OWN_TREE = { path: WORKTREE, head: 'a'.repeat(40), branch: 'issue-3562' };
const MARKS = { [WORKTREE]: SAMPLE_RUN, [FIRST]: SAMPLE_RUN, [SECOND]: SAMPLE_RUN };

function treeOf(path: string) {
  return { path, head: 'b'.repeat(40), branch: undefined };
}

function listText(...paths: readonly string[]): string {
  return paths.map((path) => `${JSON.stringify({ path, ref: 'issue-branch' })}\n`).join('');
}

function seedOf(
  git: Partial<NonNullable<FinishSeed['git']>> = {},
  rest: FinishSeed = {},
): FinishSeed {
  return {
    state: 'plan',
    effects: [],
    result: { outcome: 'completed', releaseReason: 'done' },
    texts: { [LIST_FILE]: listText(FIRST, SECOND) },
    patchText: PATCH,
    ...rest,
    git: {
      worktrees: [OWN_TREE, treeOf(FIRST), treeOf(SECOND)],
      marks: MARKS,
      statuses: { [FIRST]: ['?? merge.txt'] },
      ...git,
    },
  };
}

async function finished(seed: FinishSeed, request: Partial<FinishRequest> = {}) {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  const end = await runFinish(bench, request);
  return { bench, end };
}

function removals(bench: FinishBench): readonly (readonly unknown[])[] {
  return bench.git.calls
    .filter((call) => call.method === 'removeWorktree')
    .map((call) => call.args);
}

function eventsOf(bench: FinishBench, name: string): readonly unknown[] {
  return bench.log.events.filter((event) => event.event === name).map((event) => event.detail);
}

async function patchOf(bench: FinishBench): Promise<string | undefined> {
  const read = await run(bench.files.runs.read(SAMPLE_RUN_DIR, PATCH_FILE));
  return read.kind === 'ok' ? read.value : undefined;
}

const KEEP_ENDS: readonly {
  readonly name: string;
  readonly request: Partial<FinishRequest>;
  readonly seed: FinishSeed;
}[] = [
  {
    name: 'a failed run during a drain',
    request: {
      from: 'release',
      outcome: 'failed',
      cause: 'gate-failed: preflight',
      keepWorktree: true,
      stopping: 'drain',
    },
    seed: seedOf(),
  },
  {
    name: 'a stop of a person',
    request: {
      from: 'release',
      outcome: 'stopped',
      cause: 'stopped-by-a-person',
      keepWorktree: true,
    },
    seed: seedOf(),
  },
  {
    name: 'a failed run that keeps its worktree after gate rounds',
    request: {
      from: 'release',
      outcome: 'failed',
      cause: 'gate-failed: preflight',
      keepWorktree: true,
      stopping: 'now',
    },
    seed: seedOf(),
  },
];

describe('finish scratch pass at each end: unit tests generated from this BDD description. Given a run that made and listed scratch worktrees, When the order ends in a way that keeps the own worktree (a failed run during a drain, a stop of a person, a failed run with gate rounds under a stop), Then each listed scratch is saved and removed or kept with a scratch-kept event that names the reason, and the own worktree stays (FSP-01, FSP-02). Given a run that goes on after a pause, Then no scratch is touched (FSP-03). Given a harness that did not exit, Then each scratch stays and the event names it (FSP-04). Given a scratch that is kept for another reason, such as a process, a mark of another run or a merge in progress, Then the event names that reason (FSP-05, FSP-06). Given a clean-looking scratch with a file that an index flag hides (assume-unchanged or skip-worktree), Then it is kept with the path of the file in the reason and no remove is run (FSP-07). Given a scratch that holds an unsaved file, Then the process check runs once for it (FSP-08). Given a scratch whose end panics, Then the trace is still posted once with a worktree kept line that names the failure, and the run ends (FSP-09)', () => {
  it('[FSP-01] each end that keeps the own worktree saves a dirty listed scratch as a patch, removes both scratches and leaves the own worktree (valid)', async () => {
    for (const item of KEEP_ENDS) {
      const { bench } = await finished(item.seed, item.request);
      expect(
        removals(bench).some((args) => args[0] === WORKTREE),
        item.name,
      ).toBe(false);
      expect(removals(bench), item.name).toStrictEqual([
        [FIRST, true],
        [SECOND, false],
      ]);
      expect(await patchOf(bench), item.name).toBe(PATCH);
      expect(eventsOf(bench, 'scratch-kept'), item.name).toStrictEqual([]);
    }
  });

  it('[FSP-02] a scratch with a merge in progress is kept after a keep end, with a scratch-kept event and the reason in the trace (invalid)', async () => {
    const seed = seedOf({ operations: { [FIRST]: 'MERGE_HEAD' } });
    const { bench } = await finished(seed, {
      stopping: 'drain',
      keepWorktree: true,
      from: 'release',
      outcome: 'stopped',
      cause: 'stopped-by-a-person',
    });
    const reason = 'an operation is in progress in it (MERGE_HEAD)';
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([{ path: FIRST, reason }]);
    expect(removals(bench)).toStrictEqual([[SECOND, false]]);
    const trace = bench.tracker.commentsOf(3562).at(-1)?.body ?? '';
    expect(trace).toContain(`worktree kept: ${FIRST} (${reason})`);
  });

  it('[FSP-03] a paused run that goes on keeps its scratches and writes no event (valid)', async () => {
    const seed = seedOf({}, { noReleaseReason: true, result: { outcome: 'paused' } });
    const { bench, end } = await finished(seed);
    expect(end).toMatchObject({ kind: 'continued' });
    expect(removals(bench)).toStrictEqual([]);
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([]);
  });

  it('[FSP-04] a harness that did not exit keeps the own worktree and each scratch whole, and each scratch gets a scratch-kept event (exceptional)', async () => {
    const seed = seedOf({}, { endOutcome: 'needs-person' });
    const { bench } = await finished(seed);
    expect(removals(bench)).toStrictEqual([]);
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([
      { path: FIRST, reason: 'the harness did not exit' },
      { path: SECOND, reason: 'the harness did not exit' },
    ]);
  });

  it('[FSP-05] a scratch that a process works in, one with the mark of another run and one that is not listed are kept, and each kept scratch has an event with its reason (invalid)', async () => {
    const seed = seedOf(
      {
        processes: { [FIRST]: [{ pid: 7, command: 'node server.js' }] },
        marks: { ...MARKS, [SECOND]: 'x/y/z@1' },
      },
      {},
    );
    const { bench } = await finished(seed, {
      stopping: 'drain',
      keepWorktree: true,
      from: 'release',
      outcome: 'stopped',
      cause: 'stopped-by-a-person',
    });
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([
      { path: FIRST, reason: 'process 7 node server.js still works in it' },
      { path: SECOND, reason: 'it belongs to another run' },
    ]);
    expect(removals(bench)).toStrictEqual([]);
  });

  it('[FSP-06] a scratch that is not in the list of the run is never touched by the pass of a keep end (exceptional)', async () => {
    const seed = seedOf({}, { texts: { [LIST_FILE]: listText(SECOND) } });
    const { bench } = await finished(seed, {
      stopping: 'drain',
      keepWorktree: true,
      from: 'release',
      outcome: 'stopped',
      cause: 'stopped-by-a-person',
    });
    expect(removals(bench)).toStrictEqual([[SECOND, false]]);
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([]);
  });

  it('[FSP-07] a scratch that looks clean but hides an edit behind an index flag is kept with the hidden path in the reason, and no plain remove runs on it (invalid)', async () => {
    const seed = seedOf({ statuses: {}, tags: 'h merge.txt\0' });
    const { bench } = await finished(seed, {
      stopping: 'drain',
      keepWorktree: true,
      from: 'release',
      outcome: 'stopped',
      cause: 'stopped-by-a-person',
    });
    const reason = (path: string) =>
      `${path} has an edit that git does not see in merge.txt, which is marked assume-unchanged or skip-worktree`;
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([
      { path: FIRST, reason: reason(FIRST) },
      { path: SECOND, reason: reason(SECOND) },
    ]);
    expect(removals(bench)).toStrictEqual([]);
  });

  it('[FSP-08] the process check of a dirty scratch runs once (one daemon sweep and one listing, two reads of the process table), then the scratch is saved and removed (valid)', async () => {
    const { bench } = await finished(seedOf(), {
      stopping: 'drain',
      keepWorktree: true,
      from: 'release',
      outcome: 'stopped',
      cause: 'stopped-by-a-person',
    });
    const listings = bench.git.calls.filter(
      (call) => call.method === 'processesIn' && call.args[0] === FIRST,
    );
    expect(listings).toHaveLength(2);
    expect(removals(bench)).toStrictEqual([
      [FIRST, true],
      [SECOND, false],
    ]);
  });

  it('[FSP-09] a panic while a scratch is ended cannot skip the trace: the trace is posted once with a worktree kept line for each scratch, and the run is finished (exceptional)', async () => {
    const crash = (): void => {
      panic('the remove blew up');
    };
    const { bench, end } = await finished(seedOf({}, { crash }), {
      stopping: 'drain',
      keepWorktree: true,
      from: 'release',
      outcome: 'stopped',
      cause: 'stopped-by-a-person',
    });
    expect(end).toMatchObject({ kind: 'finished' });
    const traces = bench.tracker
      .commentsOf(3562)
      .filter((comment) => comment.body.includes('TRACE'));
    expect(traces).toHaveLength(1);
    const why = 'the end of this scratch worktree failed: the remove blew up';
    expect(traces[0]?.body).toContain(`worktree kept: ${FIRST} (${why})`);
    expect(traces[0]?.body).toContain(`worktree kept: ${SECOND} (${why})`);
    expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([
      { path: FIRST, reason: why },
      { path: SECOND, reason: why },
    ]);
  });
});
