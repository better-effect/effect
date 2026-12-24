import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import { openPull, reviewSeed, writes } from './review-kit.ts';

const rerun = (run: number): ResultEffect => ({ kind: 'rerun-failed-jobs', run });
const failedCheck = { name: 'lint', status: 'failure', link: 'https://x/runs/55', runId: 55 };

describe('rerun-failed-jobs: unit tests generated from this BDD description: Given a result that reruns the failed jobs of a run, When the run id is the id of a check run of the PR head, Then the effect is written (RRJ-01); When it is another run id, Then the result is refused with the text of the refusal and nothing is written (RRJ-02); When the item has no PR, Then the result is refused (RRJ-03)', () => {
  it('[RRJ-01] a run id of a failed check of the PR passes (valid)', async () => {
    const bench = seedBench(
      reviewSeed([rerun(55)], { pulls: [{ ...openPull(), checks: [failedCheck] }] }),
    );
    expect(await runBench(bench, {})).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(writes(bench)).toStrictEqual(['rerunFailedJobs']);
  });

  it('[RRJ-02] another run id is refused with run 99 is no check run of the PR head (invalid)', async () => {
    const bench = seedBench(
      reviewSeed([rerun(99)], { pulls: [{ ...openPull(), checks: [failedCheck] }] }),
    );
    expect(await runBench(bench, {})).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'run 99 is no check run of the PR head',
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[RRJ-03] an item with no PR is refused (exceptional)', async () => {
    const bench = seedBench({
      state: 'code-review',
      labels: ['stage:code-review'],
      effects: [rerun(55)],
    });
    expect(await runBench(bench, {})).toMatchObject({ kind: 'refused', index: 0 });
    expect(writes(bench)).toStrictEqual([]);
  });
});
