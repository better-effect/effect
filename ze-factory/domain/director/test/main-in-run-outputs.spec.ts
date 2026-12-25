import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import type { RunRecord } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR, SAMPLE_SLOT } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import { heldOf } from '../src/finish-common.ts';
import type { FinishResult } from '../src/finish-types.ts';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BASE = 'b'.repeat(40);
const COMMITTED = 'c'.repeat(40);
const MERGED = 'd'.repeat(40);
const WRITTEN = 'f'.repeat(40);
const FOREIGN = 'e'.repeat(40);
const MESSAGE = 'Take the text of main';
const MERGED_MESSAGE = 'chore: write the generated files again after the merge of main';
const CLEARED = 'environment: the conflict with main is cleared, the next run merges main';
const SOURCE = 'packages/lint/src/a.ts';
const REPORT = 'packages/lint/etc/lint.api.md';
const CONFIG = '.oxlintrc.json';
const WRITE_REPORT = ['pnpm', 'nx', 'run', 'lint:api-report-write'];
const WRITE_CONFIG = ['pnpm', 'run', 'gen:lint-config'];
const BAD = { code: 1, stderr: 'error TS2322' };
const FAULT = 'prepare-failed: install';
const FAULTS = { retryWaitsSeconds: [], requeues: 0, requeueSeconds: 60, generateTries: 0 };
const GENERATORS = [
  { when: '^packages/lint/src/', writes: REPORT, command: WRITE_REPORT },
  { when: '^packages/lint/src/', writes: CONFIG, command: WRITE_CONFIG },
];
const PROPOSAL = { base: BASE, head: COMMITTED, digest: 'x', verified: true, commits: 1 };
const PASSING: readonly ExecRule[] = [
  { match: ['git', 'rev-list'] },
  { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
  {
    match: ['pnpm', 'preflight'],
    output: {
      stdout: ['build-lint', 'affected', 'repository', 'no-stubs']
        .map((step) => `${step}  1.0s  ok`)
        .join('\n'),
    },
  },
  { match: ['pnpm'] },
  { match: ['node'] },
];

type Way = 'change' | 'handoff' | 'merge-only';

interface Case {
  readonly wrote?: readonly string[];
  readonly config?: readonly Partial<{ code: number; stderr: string }>[];
  readonly prepareFault?: string;
  readonly moves?: boolean;
  readonly conflicts?: readonly string[];
  readonly on?: boolean;
}

interface Tree {
  head: string;
  dirty: readonly string[];
  restored: readonly string[];
  commits: readonly string[];
}

interface Made {
  readonly bench: FinishBench;
  readonly ended: FinishResult;
  readonly record: RunRecord | undefined;
  readonly tree: Tree;
  readonly told: string;
  readonly runs: number;
}

const CHANGE = { base: BASE, message: MESSAGE };
const TEXTS: Readonly<Record<Way, object>> = {
  change: { outcome: 'needs-input', change: CHANGE },
  handoff: {
    outcome: 'handed-off',
    releaseReason: 'handoff',
    verification: 'the report',
    change: CHANGE,
  },
  'merge-only': { outcome: 'failed', releaseReason: 'stopped', cause: CLEARED },
};

function seedOf(way: Way, input: Case): FinishSeed {
  const ending = way === 'merge-only';
  return {
    state: 'green',
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    noReleaseReason: true,
    effects: way === 'handoff' ? GREEN_HANDOFF : [],
    git: ending ? { head: COMMITTED } : { head: BASE, status: [` M ${SOURCE}`] },
    ...(ending ? { run: { proposal: PROPOSAL } } : {}),
    rules: [
      { match: WRITE_REPORT },
      { match: WRITE_CONFIG, outputs: input.config ?? [{}] },
      ...PASSING,
    ],
  };
}

function gitOf(bench: FinishBench, tree: Tree, input: Case): FinishBench['deps']['git'] {
  const { git } = bench.deps;
  const { conflicts = [] } = input;
  const merged = (): boolean => tree.head === MERGED || tree.head === WRITTEN;
  return {
    ...git,
    head: () => async () => Promise.resolve(ok(tree.head)),
    status: () => async () =>
      Promise.resolve(
        ok([...(tree.head === BASE ? [SOURCE] : []), ...tree.dirty].map((file) => ` M ${file}`)),
      ),
    diff: (cwd, range, namesOnly) =>
      range === 'origin/main...HEAD'
        ? async () => Promise.resolve(ok(`${SOURCE}\n`))
        : git.diff(cwd, range, namesOnly),
    restoreUnstaged: (_cwd, paths) => async () => {
      tree.dirty = tree.dirty.filter((file) => !paths.includes(file));
      tree.restored = [...tree.restored, ...paths];
      return Promise.resolve(ok(undefined));
    },
    commitStaged: (_cwd, message) => async () => {
      tree.head = tree.head === BASE ? COMMITTED : WRITTEN;
      tree.dirty = [];
      tree.commits = [...tree.commits, message];
      return Promise.resolve(ok(undefined));
    },
    countCommits: (cwd, range) => {
      if (range === 'HEAD..origin/main') return async () => Promise.resolve(ok(merged() ? 0 : 3));
      return range.includes('..origin/issue-')
        ? async () => Promise.resolve(ok(0))
        : git.countCommits(cwd, range);
    },
    mergedCommit: () => async () => Promise.resolve(ok({ sha: MERGED, conflicts })),
    merge: () => async () => {
      tree.head = MERGED;
      return Promise.resolve(ok('merged' as const));
    },
  };
}

async function finished(way: Way, input: Case = {}): Promise<Made> {
  const { wrote = [REPORT], on = true, moves = false } = input;
  const seed = seedOf(way, input);
  const bench = finishBench(seed);
  const tree: Tree = {
    head: way === 'merge-only' ? COMMITTED : BASE,
    dirty: [],
    restored: [],
    commits: [],
  };
  const resultText = JSON.stringify({ ...bench.input.result, ...TEXTS[way] });
  await prepareFiles(bench, { ...seed, resultText }, GREEN_READY_BODIES);
  await run(bench.files.runs.write(`${SAMPLE_RUN_DIR}/inputs`, 'main-conflicts.md', 'old\n'));
  const ended = await runFinish({
    ...bench,
    deps: {
      ...bench.deps,
      faults: { ...FAULTS, mergeMainInRun: on },
      generators: GENERATORS,
      exists: (file) => async () =>
        Promise.resolve(
          ok(['/inputs/main-conflicts.md', REPORT, CONFIG].some((name) => file.endsWith(name))),
        ),
      mergedTree: () => async () => Promise.resolve(ok(input.prepareFault)),
      exec: (request) => {
        const line = [request.command, ...request.args].join(' ');
        const made = GENERATORS.find((each) => each.command.join(' ') === line);
        if (made !== undefined && tree.head === MERGED) {
          if (wrote.includes(made.writes)) tree.dirty = [...tree.dirty, made.writes];
          if (moves) tree.head = FOREIGN;
        }
        return bench.exec(request);
      },
      git: gitOf(bench, tree, input),
    },
  });
  return {
    bench,
    ended,
    record: heldOf(bench.deps, SAMPLE_SLOT)?.run,
    tree,
    told: bench.followUps.flatMap((each) => each.lines).join('\n'),
    runs: bench.exec.calls.filter((call) => call.args.includes('gen:lint-config')).length,
  };
}

function handedOff({ bench }: Made): boolean {
  const verified = bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .some((comment) => comment.body.startsWith('VERIFIED'));
  return verified || bench.git.shaPushes.length > 0;
}

describe('generated files after main is merged inside the run', () => {
  it('[MRO-01] the output is committed on the merge, and the proposal and the follow-up name the new head (valid)', async () => {
    const { record, told, tree } = await finished('change', { wrote: [REPORT, CONFIG] });
    expect(tree.commits).toStrictEqual([MESSAGE, MERGED_MESSAGE]);
    expect(record?.proposal).toMatchObject({ head: WRITTEN, verified: true });
    expect(told).toContain(WRITTEN);
    expect(told).toContain(REPORT);
    expect(told).toContain(CONFIG);
  });

  it('[MRO-02] a change with its hand-off pushes the commit with the output (valid)', async () => {
    const { bench, ended, tree } = await finished('handoff');
    expect(ended).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(tree.commits).toStrictEqual([MESSAGE, MERGED_MESSAGE]);
    expect(bench.git.shaPushes).toStrictEqual([{ sha: WRITTEN, branch: 'issue-3562' }]);
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[MRO-03] a run that ends only for the merge gets the output, the new head and no unverified proposal (valid)', async () => {
    const { ended, record, told, tree } = await finished('merge-only');
    expect(ended.kind).toBe('follow-up');
    expect(tree.commits).toStrictEqual([MERGED_MESSAGE]);
    expect(record?.mainMerge).toBe(WRITTEN);
    expect(record?.proposal).toBeUndefined();
    expect(told).toContain(WRITTEN);
  });

  it('[MRO-04] after a failed prepare no generator runs, and the follow-up names the fault, the merge and the retry before any effect (exceptional)', async () => {
    for (const way of ['change', 'handoff', 'merge-only'] as const) {
      const made = await finished(way, { prepareFault: FAULT });
      expect(made.ended.kind).toBe('follow-up');
      expect(made.runs).toBe(way === 'merge-only' ? 0 : 1);
      expect(made.tree.commits).not.toContain(MERGED_MESSAGE);
      expect(made.tree.head).toBe(MERGED);
      expect(made.record?.mainMerge).toBe(MERGED);
      expect(made.record?.proposal).toBeUndefined();
      expect(made.told).toContain(FAULT);
      expect(made.told).toContain(`Send \`change\` with \`base\` ${MERGED}`);
      expect(handedOff(made)).toBe(false);
    }
  });

  it('[MRO-05] when one generator writes and another fails, nothing is committed, the written file comes back, and the follow-up holds the failure before any effect (exceptional)', async () => {
    for (const way of ['change', 'handoff', 'merge-only'] as const) {
      const config = way === 'merge-only' ? [BAD] : [{}, BAD];
      const made = await finished(way, { config });
      expect(made.ended.kind).toBe('follow-up');
      expect(made.tree.commits).not.toContain(MERGED_MESSAGE);
      expect(made.tree).toMatchObject({ head: MERGED, dirty: [], restored: [REPORT] });
      expect(made.record?.mainMerge).toBe(MERGED);
      expect(made.record?.proposal).toBeUndefined();
      expect(made.told).toContain(BAD.stderr);
      expect(made.told).toContain(`Send \`change\` with \`base\` ${MERGED}`);
      expect(handedOff(made)).toBe(false);
    }
  });

  it('[MRO-06] [regression] an unchanged output makes no commit, and with a conflict that stays or the key off nothing merges and no generator runs again (valid, invalid)', async () => {
    const same = await finished('change', { wrote: [] });
    expect(same.tree).toMatchObject({ head: MERGED, commits: [MESSAGE] });
    expect(same.record?.proposal).toMatchObject({ head: MERGED, verified: true });
    for (const input of [{ conflicts: ['packages/a.ts'] }, { on: false }]) {
      const kept = await finished('change', input);
      expect(kept.tree).toMatchObject({ head: COMMITTED, commits: [MESSAGE] });
      expect(kept.runs).toBe(1);
    }
  });

  it('[MRO-07] a head that moved while a generator ran ends the run with no output commit and no push, also with no proposal and with no output (exceptional)', async () => {
    for (const way of ['merge-only', 'handoff'] as const) {
      for (const wrote of [[REPORT], []]) {
        const made = await finished(way, { wrote, moves: true });
        expect(made.ended.kind).toBe('finished');
        expect(made.tree.commits).not.toContain(MERGED_MESSAGE);
        expect(made.bench.git.shaPushes).toStrictEqual([]);
        expect(made.bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body).toContain(
          'worktree-changed-outside-director',
        );
      }
    }
  });
});
