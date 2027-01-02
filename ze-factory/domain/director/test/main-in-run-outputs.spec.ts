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

interface Commit {
  readonly message: string;
  readonly parent: string;
  readonly paths: readonly string[];
}

interface Call {
  readonly command: string;
  readonly head: string;
}

interface Tree {
  head: string;
  dirty: readonly string[];
  staged: readonly string[];
  stagings: readonly string[];
  restored: readonly string[];
  commits: readonly Commit[];
  calls: readonly Call[];
  gates: number;
}

interface Made {
  readonly bench: FinishBench;
  readonly ended: FinishResult;
  readonly record: RunRecord | undefined;
  readonly tree: Tree;
  readonly told: string;
}

const FIRST_CALLS: readonly Call[] = [
  { command: WRITE_REPORT.join(' '), head: BASE },
  { command: WRITE_CONFIG.join(' '), head: BASE },
];
const FIRST_COMMIT: Commit = { message: MESSAGE, parent: BASE, paths: [SOURCE] };
const NO_EFFECT = { gates: 0, labels: ['stage:green'], verified: false, pushes: 0 };

function outputCommit(...paths: readonly string[]): Commit {
  return { message: MERGED_MESSAGE, parent: MERGED, paths };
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
    status: () => async () => {
      const source = tree.head === BASE && !tree.staged.includes(SOURCE) ? [SOURCE] : [];
      return Promise.resolve(
        ok([
          ...[...source, ...tree.dirty].map((file) => ` M ${file}`),
          ...tree.staged.map((file) => `M  ${file}`),
        ]),
      );
    },
    stagedPaths: () => async () =>
      Promise.resolve(ok(tree.staged.map((path) => ({ path, regular: true })))),
    stagePaths: (_cwd, paths) => async () => {
      tree.dirty = tree.dirty.filter((file) => !paths.includes(file));
      tree.staged = [...new Set([...tree.staged, ...paths])];
      tree.stagings = [...tree.stagings, ...paths];
      return Promise.resolve(ok(undefined));
    },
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
      const commit = { message, parent: tree.head, paths: tree.staged.toSorted() };
      tree.commits = [...tree.commits, commit];
      tree.head = tree.head === BASE ? COMMITTED : WRITTEN;
      tree.staged = [];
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
    staged: [],
    stagings: [],
    restored: [],
    commits: [],
    calls: [],
    gates: 0,
  };
  const { gating } = bench.deps;
  const resultText = JSON.stringify({ ...bench.input.result, ...TEXTS[way] });
  await prepareFiles(bench, { ...seed, resultText }, GREEN_READY_BODIES);
  await run(bench.files.runs.write(`${SAMPLE_RUN_DIR}/inputs`, 'main-conflicts.md', 'old\n'));
  const ended = await runFinish({
    ...bench,
    deps: {
      ...bench.deps,
      faults: { ...FAULTS, mergeMainInRun: on },
      generators: GENERATORS,
      gating: {
        ...gating,
        runner: () => {
          tree.gates += 1;
          return gating.runner();
        },
      },
      exists: (file) => async () =>
        Promise.resolve(
          ok(['/inputs/main-conflicts.md', REPORT, CONFIG].some((name) => file.endsWith(name))),
        ),
      mergedTree: () => async () => Promise.resolve(ok(input.prepareFault)),
      exec: (request) => {
        const line = [request.command, ...request.args].join(' ');
        const made = GENERATORS.find((each) => each.command.join(' ') === line);
        if (made !== undefined) tree.calls = [...tree.calls, { command: line, head: tree.head }];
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
  };
}

function effectsOf({ bench, tree }: Made): object {
  return {
    gates: tree.gates,
    labels: bench.tracker.labelsOf(SAMPLE_ISSUE),
    verified: bench.tracker
      .commentsOf(SAMPLE_ISSUE)
      .some((comment) => comment.body.startsWith('VERIFIED')),
    pushes: bench.git.shaPushes.length,
  };
}

describe('generated files after main is merged inside the run', () => {
  it('[MRO-01] the output is committed on the merge, and the proposal and the follow-up name the new head (valid)', async () => {
    const { bench, record, told, tree } = await finished('change', { wrote: [REPORT, CONFIG] });
    expect(tree.commits).toStrictEqual([FIRST_COMMIT, outputCommit(CONFIG, REPORT)]);
    expect(record?.proposal).toMatchObject({ head: WRITTEN, verified: true });
    const cleared = bench.followUps
      .flatMap((each) => each.lines)
      .filter((line) => line.includes('cleared the conflict with main'));
    expect(cleared).toHaveLength(1);
    expect(cleared[0]).toContain(
      `The head is now ${WRITTEN}. Use it as \`base\` of the next \`change\``,
    );
    expect(told).not.toContain(`The head is now ${MERGED}. Use it as`);
    expect(told).toContain(REPORT);
    expect(told).toContain(CONFIG);
  });

  it('[MRO-02] a change with its hand-off pushes the commit with the output (valid)', async () => {
    const { bench, ended, tree } = await finished('handoff');
    expect(ended).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(tree.commits).toStrictEqual([FIRST_COMMIT, outputCommit(REPORT)]);
    expect(tree.gates).toBe(1);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan-review']);
    expect(bench.git.shaPushes).toStrictEqual([{ sha: WRITTEN, branch: 'issue-3562' }]);
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[MRO-03] a run that ends only for the merge gets the output, the new head and no unverified proposal (valid)', async () => {
    const { ended, record, told, tree } = await finished('merge-only');
    expect(ended.kind).toBe('follow-up');
    expect(tree.commits).toStrictEqual([outputCommit(REPORT)]);
    expect(record?.mainMerge).toBe(WRITTEN);
    expect(record?.proposal).toBeUndefined();
    expect(told).toContain(WRITTEN);
  });

  it('[MRO-04] after a failed prepare no generator runs, and the follow-up names the fault, the merge and the retry before any effect (exceptional)', async () => {
    for (const way of ['change', 'handoff', 'merge-only'] as const) {
      const made = await finished(way, { prepareFault: FAULT });
      expect(made.ended.kind).toBe('follow-up');
      expect(made.tree.calls).toStrictEqual(way === 'merge-only' ? [] : FIRST_CALLS);
      expect(made.tree.commits).toStrictEqual(way === 'merge-only' ? [] : [FIRST_COMMIT]);
      expect(made.tree.head).toBe(MERGED);
      expect(made.record?.mainMerge).toBe(MERGED);
      expect(made.record?.proposal).toBeUndefined();
      expect(made.told).toContain(FAULT);
      expect(made.told).toContain(`Send \`change\` with \`base\` ${MERGED}`);
      expect(effectsOf(made)).toStrictEqual(NO_EFFECT);
    }
  });

  it('[MRO-05] when one generator writes and another fails, nothing is committed, the written file comes back, and the follow-up holds the failure before any effect (exceptional)', async () => {
    for (const way of ['change', 'handoff', 'merge-only'] as const) {
      const config = way === 'merge-only' ? [BAD] : [{}, BAD];
      const made = await finished(way, { config });
      expect(made.ended.kind).toBe('follow-up');
      expect(made.tree.commits).toStrictEqual(way === 'merge-only' ? [] : [FIRST_COMMIT]);
      expect(made.tree.stagings.filter((file) => file !== SOURCE)).toStrictEqual([]);
      expect(made.tree).toMatchObject({
        head: MERGED,
        dirty: [],
        staged: [],
        restored: [REPORT],
      });
      expect(made.record?.mainMerge).toBe(MERGED);
      expect(made.record?.proposal).toBeUndefined();
      expect(made.told).toContain(BAD.stderr);
      expect(made.told).toContain(`Send \`change\` with \`base\` ${MERGED}`);
      expect(effectsOf(made)).toStrictEqual(NO_EFFECT);
    }
  });

  it('[MRO-06] [regression] an unchanged output makes no commit, and with a conflict that stays or the key off nothing merges and no generator runs again (valid, invalid)', async () => {
    const same = await finished('change', { wrote: [] });
    expect(same.tree).toMatchObject({ head: MERGED, commits: [FIRST_COMMIT] });
    expect(same.record?.proposal).toMatchObject({ head: MERGED, verified: true });
    for (const input of [{ conflicts: ['packages/a.ts'] }, { on: false }]) {
      const kept = await finished('change', input);
      expect(kept.tree).toMatchObject({ head: COMMITTED, commits: [FIRST_COMMIT] });
      expect(kept.tree.calls).toStrictEqual(FIRST_CALLS);
    }
  });

  it('[MRO-07] a head that moved while a generator ran ends the run with no output commit and no push, also with no proposal and with no output (exceptional)', async () => {
    for (const way of ['merge-only', 'handoff'] as const) {
      for (const wrote of [[REPORT], []]) {
        const made = await finished(way, { wrote, moves: true });
        expect(made.ended.kind).toBe('finished');
        expect(made.tree.commits).toStrictEqual(way === 'merge-only' ? [] : [FIRST_COMMIT]);
        expect(made.bench.git.shaPushes).toStrictEqual([]);
        expect(made.bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body).toContain(
          'worktree-changed-outside-director',
        );
      }
    }
  });
});
