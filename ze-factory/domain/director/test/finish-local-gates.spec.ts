import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_RUN_DIR,
  SAMPLE_SHA,
  samplePull,
} from '@better-effect/zf-testkit';
import type { LocalGatesConfig } from '@better-effect/zf-model';
import {
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  WORKTREE,
  finishBench,
  prepareFiles,
  runFinish,
} from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';

const MAIN = 'm'.repeat(40);
const GOOD = [
  'build-lint  1.0s  ok',
  'affected  1.0s  ok',
  'repository  1.0s  ok',
  'no-stubs  1.0s  ok',
].join('\n');
const RED_LOCAL: LocalGatesConfig = {
  red: [
    'clean-tree',
    'has-commits',
    'remote-moved',
    'red-scope',
    'clean-room',
    'vocabulary',
    'red-proof',
    'red-lint-types',
  ],
};
const RED_HANDOFF: FinishSeed['effects'] = [
  { kind: 'push' },
  { kind: 'comment', on: 'pr', marker: 'tests-ready', bodyFile: 'bodies/ready.md' },
  { kind: 'swap-state-label', from: 'red', to: 'red-review', row: 'red-handoff' },
];
const RED_READY_BODIES = {
  'bodies/ready.md': `RED READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${SAMPLE_SHA}`,
};
const GREEN_LOCAL: LocalGatesConfig = {
  green: [
    'clean-tree',
    'has-commits',
    'remote-moved',
    'main-merge',
    'frozen-paths',
    'clean-room',
    'vocabulary',
    'lint-types',
  ],
};

function seedOf(patch: FinishSeed): FinishSeed {
  return {
    state: 'green',
    effects: GREEN_HANDOFF,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: [
      { match: ['git', 'rev-list'] },
      { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
      { match: ['pnpm', 'preflight'], output: { stdout: GOOD } },
      { match: ['pnpm', 'nx'] },
    ],
    git: {
      remote: { 'origin/main': MAIN, 'issue-3562': SAMPLE_SHA },
      ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
    },
    ...patch,
  };
}

async function finished(seed: FinishSeed) {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, seed.state === 'red' ? RED_READY_BODIES : GREEN_READY_BODIES);
  const end = await runFinish(bench);
  return { bench, end };
}

function preflights(bench: Awaited<ReturnType<typeof finished>>['bench']): number {
  return bench.exec.calls.filter((call) => call.args[0] === 'preflight').length;
}

function skipped(bench: Awaited<ReturnType<typeof finished>>['bench']): readonly unknown[] {
  return bench.log.events.filter((event) => event.event === 'gate-skipped');
}

describe('the local gates of the finish: unit tests generated from this BDD description: Given a config that lists the local gates of a stage, When a green run finishes, Then the runner runs the listed gates only, still pushes and hands off, and writes one gate-skipped event for the gate that it leaves out (LGF-01), a red run with the same config still runs the preflight (LGF-02), a config with no key runs every gate as before and writes no event (LGF-03), a list for the other stage changes nothing (LGF-04), a red run with red-proof in place of the preflight runs no preflight, pushes, hands off and writes one gate-skipped event for the preflight of red (LGF-05), and a finding of red-proof comes back to the model as a follow-up with no push (LGF-06), and a conflict with main writes the conflict files of the run again from the fetched main (LGF-07), and lanes of gates let the jobs of one run go beside each other (LGF-08), and so does the key of the parts of a lint gate, with no lanes (LGF-09)', () => {
  it('[LGF-01] a green run with the preflight left out runs no preflight, pushes, hands off and writes one gate-skipped event (valid)', async () => {
    const { bench, end } = await finished(seedOf({ localGates: GREEN_LOCAL }));
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(preflights(bench)).toBe(0);
    expect(bench.git.calls.map((call) => call.method)).toContain('pushSha');
    expect(skipped(bench)).toStrictEqual([
      {
        event: 'gate-skipped',
        detail: { gate: 'preflight', stage: 'green', why: 'local-gates', issue: 3562 },
      },
    ]);
    expect(bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '').not.toContain('preflight');
  });

  it('[LGF-07] a green head that conflicts with main gets the conflict files written again from the fetched main, with no push (invalid)', async () => {
    const seed = seedOf({
      git: {
        head: SAMPLE_SHA,
        remote: { 'origin/main': MAIN, 'issue-3562': SAMPLE_SHA },
        ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
        files: { [`${MAIN}:a.ts`]: 'main now\n' },
        mergeChecks: {
          [`${SAMPLE_SHA}|origin/main`]: {
            kind: 'conflict',
            tree: 't'.repeat(40),
            files: ['a.ts'],
          },
        },
      },
    });
    const { bench, end } = await finished(seed);
    expect(end.kind).toBe('follow-up');
    expect(bench.git.calls.map((call) => call.method)).not.toContain('pushSha');
    const read = async (dir: string, name: string): Promise<unknown> =>
      run(bench.files.runs.read(`${SAMPLE_RUN_DIR}/inputs${dir}`, name));
    expect(await read('/main-side', 'a.ts')).toMatchObject({ value: 'main now\n' });
    expect(JSON.stringify(await read('', 'main-conflicts.md'))).toContain(
      `the text of main at \`${MAIN}\``,
    );
  });

  it('[LGF-02] a red run runs its preflight when only green leaves it out (valid)', async () => {
    const { bench } = await finished(
      seedOf({
        state: 'red',
        effects: [
          { kind: 'push' },
          {
            kind: 'swap-state-label',
            from: 'red',
            to: 'red-review',
            row: 'red-handoff-swap-repair',
          },
        ],
        localGates: GREEN_LOCAL,
      }),
    );
    expect(preflights(bench)).toBeGreaterThan(0);
    expect(skipped(bench)).toStrictEqual([]);
  });

  it('[LGF-03] a config with no localGates key runs the preflight of green and writes no gate-skipped event (exceptional)', async () => {
    const { bench, end } = await finished(seedOf({}));
    expect(end).toMatchObject({ kind: 'finished' });
    expect(preflights(bench)).toBe(1);
    expect(skipped(bench)).toStrictEqual([]);
  });

  it('[LGF-04] a list that names only the other stage leaves green with all its gates (exceptional)', async () => {
    const { bench } = await finished(
      seedOf({ localGates: { red: ['clean-tree', 'has-commits'] } }),
    );
    expect(preflights(bench)).toBe(1);
    expect(skipped(bench)).toStrictEqual([]);
  });

  it('[LGF-05] a red run whose list swaps the preflight for red-proof runs no preflight, pushes, hands off and writes one gate-skipped event for the preflight of red (valid)', async () => {
    const { bench, end } = await finished(
      seedOf({ state: 'red', effects: RED_HANDOFF, localGates: RED_LOCAL, pulls: [samplePull(7)] }),
    );
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(preflights(bench)).toBe(0);
    expect(bench.git.calls.map((call) => call.method)).toContain('pushSha');
    expect(skipped(bench)).toStrictEqual([
      {
        event: 'gate-skipped',
        detail: { gate: 'preflight', stage: 'red', why: 'local-gates', issue: 3562 },
      },
    ]);
  });

  it('[LGF-06] a red result that expects failures but changes no spec gets the finding of red-proof as a follow-up and no push (invalid)', async () => {
    const { bench, end } = await finished(
      seedOf({
        state: 'red',
        effects: RED_HANDOFF,
        result: { outcome: 'handed-off', releaseReason: 'handoff', expectedRedFailures: true },
        localGates: RED_LOCAL,
      }),
    );
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(preflights(bench)).toBe(0);
    expect(bench.git.calls.map((call) => call.method)).not.toContain('pushSha');
    expect(bench.followUps).toHaveLength(1);
    expect(bench.followUps[0]?.lines.join('\n') ?? '').toContain('red-proof');
    expect(bench.followUps[0]?.lines.join('\n') ?? '').toContain('change no spec file');
  });

  it('[LGF-08] with lanes of gates the green run passes and hands off, and its queue jobs may run beside each other, while with no lanes they may not (valid, invalid)', async () => {
    const lanes = [['clean-room'], ['lint-types'], ['vocabulary']];
    const wide = await finished(seedOf({ localGates: GREEN_LOCAL, gateLanes: lanes }));
    expect(wide.end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(wide.bench.queued.length).toBeGreaterThan(0);
    expect(wide.bench.queued.every((job) => job.beside === true)).toBe(true);
    const row = await finished(seedOf({ localGates: GREEN_LOCAL }));
    expect(row.bench.queued.some((job) => job.beside === true)).toBe(false);
  });

  it('[LGF-09] with the parts of a lint gate beside each other the green run hands off, its jobs may run beside each other with no lanes, and the key off keeps them in a row (valid, invalid)', async () => {
    const lintParts = { beside: true, alone: [] };
    const wide = await finished(seedOf({ localGates: GREEN_LOCAL, lintParts }));
    expect(wide.end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(wide.bench.queued.length).toBeGreaterThan(0);
    expect(wide.bench.queued.every((job) => job.beside === true)).toBe(true);
    const off = { beside: false, alone: [] };
    const row = await finished(seedOf({ localGates: GREEN_LOCAL, lintParts: off }));
    expect(row.bench.queued.some((job) => job.beside === true)).toBe(false);
  });
});
