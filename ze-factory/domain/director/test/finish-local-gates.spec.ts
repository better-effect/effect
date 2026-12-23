import { describe, expect, it } from '@rstest/core';
import { SAMPLE_ISSUE, SAMPLE_SHA } from '@better-effect/zf-testkit';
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
const GREEN_LOCAL: LocalGatesConfig = {
  green: [
    'clean-tree',
    'has-commits',
    'remote-moved',
    'main-merge',
    'frozen-paths',
    'clean-room',
    'vocabulary',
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
  await prepareFiles(bench, seed, GREEN_READY_BODIES);
  const end = await runFinish(bench);
  return { bench, end };
}

function preflights(bench: Awaited<ReturnType<typeof finished>>['bench']): number {
  return bench.exec.calls.filter((call) => call.args[0] === 'preflight').length;
}

function skipped(bench: Awaited<ReturnType<typeof finished>>['bench']): readonly unknown[] {
  return bench.log.events.filter((event) => event.event === 'gate-skipped');
}

describe('the local gates of the finish: unit tests generated from this BDD description: Given a config that lists the local gates of a stage, When a green run finishes, Then the runner runs the listed gates only, still pushes and hands off, and writes one gate-skipped event for the gate that it leaves out (LGF-01), a red run with the same config still runs the preflight (LGF-02), a config with no key runs every gate as before and writes no event (LGF-03), and a list for the other stage changes nothing (LGF-04)', () => {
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
});
