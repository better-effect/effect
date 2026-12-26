import { describe, expect, it } from '@rstest/core';
import type { PullCheck, ResultEffect, WorkState } from '@better-effect/zf-model';
import { RERUN_VERDICT_WHY } from '../src/effect-failed-check.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import { openPull, PULL, writes } from './review-kit.ts';

const RERUN: ResultEffect = { kind: 'rerun-verdict' };

function check(name: string, status: string): PullCheck {
  return { name, status, link: `https://x/${name}`, runId: 55 };
}

function benchOf(checks: readonly PullCheck[], state: WorkState = 'merge'): Bench {
  return seedBench({
    state,
    effects: [RERUN],
    pulls: [{ ...openPull(), checks }],
    run: { pull: PULL },
  });
}

const STUCK = [
  check('review/verdict', 'success'),
  check('Verdict', 'failure'),
  check('CI', 'failure'),
];

describe('a rerun of the Verdict job in merge', () => {
  it('[RVM-01] a red Verdict job beside a success status is run again from merge (valid)', async () => {
    const bench = benchOf(STUCK);
    expect(await runBench(bench)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(writes(bench)).toStrictEqual(['rerunVerdict']);
  });

  it('[RVM-02] with no success status, a second red status or a green or running job it is refused (invalid)', async () => {
    const cases = [
      [check('Verdict', 'failure')],
      [check('review/verdict', 'pending'), check('Verdict', 'failure')],
      [...STUCK, check('review/verdict', 'failure')],
      [check('review/verdict', 'success'), check('Verdict', 'success')],
      [check('review/verdict', 'success'), check('Verdict', 'in_progress')],
      [],
    ];
    for (const checks of cases) {
      const bench = benchOf(checks);
      expect(await runBench(bench)).toStrictEqual({
        kind: 'refused',
        index: 0,
        why: RERUN_VERDICT_WHY,
      });
      expect(writes(bench)).toStrictEqual([]);
    }
  });

  it('[RVM-03] in code review it still follows a success status of the same result, and an item with no PR is refused (exceptional)', async () => {
    expect(await runBench(benchOf(STUCK, 'code-review'))).toMatchObject({ kind: 'refused' });
    const bare = seedBench({ state: 'merge', effects: [RERUN] });
    expect(await runBench(bare)).toMatchObject({ kind: 'refused', why: RERUN_VERDICT_WHY });
  });
});
