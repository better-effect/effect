import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { REVIEW_ONLY_WHY } from '../src/effect-failed-check.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import { openPull, reviewSeed, writes } from './review-kit.ts';

const RETURNED: readonly ResultEffect[] = [
  { kind: 'comment', on: 'issue', marker: 'failed-check', bodyFile: 'bodies/failed-check.md' },
  { kind: 'swap-state-label', from: 'code-review', to: 'green', row: 'code-failed-check' },
];
const BODIES = { 'bodies/failed-check.md': 'CI RED CI\nhead abc' };

const check = (name: string, status: string) => ({
  name,
  status,
  link: `https://x/${name}`,
  runId: 55,
});

const returned = (checks: readonly ReturnType<typeof check>[]) =>
  seedBench(reviewSeed([...RETURNED], { pulls: [{ ...openPull(), checks: [...checks] }] }));

describe('return for a check that only the review can turn green: unit tests generated from this BDD description: Given a code review that returns a PR to GREEN for a failed check, When only Verdict, review/verdict and CI failed, Then the marker is refused with the reason and nothing is written (ROF-01, ROF-02); When a job of the PR failed too, or CI failed with no Verdict, Then the return is written (ROF-03, ROF-04); When no check failed or the PR is gone, Then this rule refuses nothing (ROF-05)', () => {
  it('[ROF-01] Verdict and CI alone are no reason to return the PR, and nothing is written (invalid)', async () => {
    const bench = returned([
      check('Verdict', 'failure'),
      check('CI', 'failure'),
      check('Gates', 'success'),
    ]);
    expect(await runBench(bench, BODIES)).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: REVIEW_ONLY_WHY,
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[ROF-02] the status review/verdict counts as the review too (invalid)', async () => {
    const bench = returned([check('review/verdict', 'failure'), check('CI', 'failure')]);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'refused', index: 0 });
  });

  it('[ROF-03] a failed job beside Verdict is a reason: the marker and the move are written (valid)', async () => {
    const bench = returned([
      check('Verdict', 'failure'),
      check('CI', 'failure'),
      check('Gates', 'failure'),
    ]);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 2 });
  });

  it('[ROF-04] CI that fails while Verdict passes hides a job, so the return is written (valid)', async () => {
    const bench = returned([check('Verdict', 'success'), check('CI', 'failure')]);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 2 });
  });

  it('[ROF-05] with no failed check this rule refuses nothing (exceptional)', async () => {
    const bench = returned([check('Gates', 'success')]);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 2 });
  });
});
