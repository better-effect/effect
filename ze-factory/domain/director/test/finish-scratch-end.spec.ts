import { createHash } from 'node:crypto';
import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import type { FinishRequest } from '../src/finish-types.ts';
import { SAMPLE_MAIN_CLONE, SAMPLE_RUN, SAMPLE_RUN_DIR, rawLine } from '@better-effect/zf-testkit';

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

describe('finish scratch pass at each end: unit tests generated from this BDD description. Given a run that made and listed scratch worktrees, When the order ends in a way that keeps the own worktree (a failed run during a drain, a stop of a person, a failed run with gate rounds under a stop), Then each listed scratch is saved and removed or kept with a scratch-kept event that names the reason, and the own worktree stays (FSP-01, FSP-02). Given a run that goes on after a pause, Then no scratch is touched (FSP-03). Given a harness that did not exit, Then each scratch stays and the event names it (FSP-04). Given a scratch that is kept for another reason, such as a process, a mark of another run or a merge in progress, Then the event names that reason (FSP-05, FSP-06)', () => {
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

  describe('the merge that the runner started in its own scratch', () => {
    const MERGE_HEAD = 'c'.repeat(40);
    const FINGERPRINT = createHash('sha256')
      .update(rawLine({ path: 'x.txt' }))
      .digest('hex');
    const KEEP_REQUEST: Partial<FinishRequest> = {
      stopping: 'drain',
      keepWorktree: true,
      from: 'release',
      outcome: 'stopped',
      cause: 'stopped-by-a-person',
    };

    function mergeLine(patch: Record<string, string> = {}): string {
      const merge = {
        head: 'b'.repeat(40),
        mergeHead: MERGE_HEAD,
        fingerprint: FINGERPRINT,
        ...patch,
      };
      return `${JSON.stringify({ path: FIRST, ref: 'issue-branch-merged-with-main', merge })}\n`;
    }

    function mergeSeed(
      git: Partial<NonNullable<FinishSeed['git']>> = {},
      line: string = mergeLine(),
    ): FinishSeed {
      return seedOf(
        {
          statuses: {},
          heads: { [FIRST]: 'b'.repeat(40) },
          operations: { [FIRST]: 'MERGE_HEAD' },
          gitFiles: { [`${FIRST}::MERGE_HEAD`]: `${MERGE_HEAD}\n` },
          ...git,
        },
        { texts: { [LIST_FILE]: line } },
      );
    }

    function aborts(bench: FinishBench): readonly unknown[] {
      return bench.git.calls
        .filter((call) => call.method === 'abortMerge')
        .map((call) => call.args);
    }

    it('[FSP-07] a merge that the runner recorded and that nobody changed is aborted in the scratch, and the clean scratch is then removed with the plain remove (valid)', async () => {
      const { bench } = await finished(mergeSeed(), KEEP_REQUEST);
      expect(aborts(bench)).toStrictEqual([[FIRST]]);
      expect(eventsOf(bench, 'scratch-merge-aborted')).toStrictEqual([
        { path: FIRST, mergeHead: MERGE_HEAD },
      ]);
      expect(removals(bench)).toStrictEqual([[FIRST, false]]);
      expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([]);
    });

    it('[FSP-08] a scratch with a merge and no record of the runner is never aborted, and the merge keeps it with its event (invalid)', async () => {
      const bare = `${JSON.stringify({ path: FIRST, ref: 'issue-branch' })}\n`;
      const { bench } = await finished(mergeSeed({}, bare), KEEP_REQUEST);
      expect(aborts(bench)).toStrictEqual([]);
      expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([
        { path: FIRST, reason: 'an operation is in progress in it (MERGE_HEAD)' },
      ]);
      expect(removals(bench)).toStrictEqual([]);
    });

    it('[FSP-09] a record whose head, merge head or file fingerprint is not what the scratch holds now is not aborted, and the reason is logged (invalid)', async () => {
      const cases: readonly { readonly line: string; readonly reason: string }[] = [
        {
          line: mergeLine({ head: 'd'.repeat(40) }),
          reason: `the head of ${FIRST} is not the head that the runner merged`,
        },
        {
          line: mergeLine({ mergeHead: 'e'.repeat(40) }),
          reason: `the merge in ${FIRST} is not the merge that the runner started`,
        },
        {
          line: mergeLine({ fingerprint: 'f'.repeat(64) }),
          reason: `a file of ${FIRST} is not as the merge of the runner left it`,
        },
      ];
      for (const item of cases) {
        const { bench } = await finished(mergeSeed({}, item.line), KEEP_REQUEST);
        expect(aborts(bench), item.reason).toStrictEqual([]);
        expect(eventsOf(bench, 'scratch-merge-kept'), item.reason).toStrictEqual([
          { path: FIRST, reason: item.reason },
        ]);
        expect(removals(bench), item.reason).toStrictEqual([]);
      }
    });

    it('[FSP-10] a process in the scratch, a rebase in progress and a git folder that the main clone does not list stop the abort (invalid)', async () => {
      const cases: Partial<NonNullable<FinishSeed['git']>>[] = [
        { processes: { [FIRST]: [{ pid: 9, command: 'node watch.js' }] } },
        { operations: { [FIRST]: 'rebase-merge' } },
        { admins: { [FIRST]: null } },
      ];
      for (const git of cases) {
        const { bench } = await finished(mergeSeed(git), KEEP_REQUEST);
        expect(aborts(bench), JSON.stringify(git)).toStrictEqual([]);
        expect(
          removals(bench).some((args) => args[0] === FIRST),
          JSON.stringify(git),
        ).toBe(false);
      }
    });

    it('[FSP-11] a merge --abort that git refuses keeps the scratch with both events (exceptional)', async () => {
      const seed = mergeSeed();
      const bench = finishBench(seed);
      await prepareFiles(bench, seed);
      bench.git.failNext('abortMerge', 'index.lock exists');
      await runFinish(bench, KEEP_REQUEST);
      expect(eventsOf(bench, 'scratch-merge-kept')).toStrictEqual([
        { path: FIRST, reason: `the merge in ${FIRST} was not aborted: index.lock exists` },
      ]);
      expect(eventsOf(bench, 'scratch-kept')).toStrictEqual([
        { path: FIRST, reason: 'an operation is in progress in it (MERGE_HEAD)' },
      ]);
      expect(removals(bench)).toStrictEqual([]);
    });

    it('[FSP-12] a record that is broken text gives no abort (exceptional)', async () => {
      const broken = `${JSON.stringify({ path: FIRST, merge: { head: 1 } })}\n`;
      const { bench } = await finished(mergeSeed({}, broken), KEEP_REQUEST);
      expect(aborts(bench)).toStrictEqual([]);
      expect(eventsOf(bench, 'scratch-merge-aborted')).toStrictEqual([]);
    });
  });
});
