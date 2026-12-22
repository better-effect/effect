import { describe, expect, it } from '@rstest/core';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import type { ResultEffect } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';

const backToPlan: ResultEffect = {
  kind: 'swap-state-label',
  from: 'red',
  to: 'plan',
  row: 'red-to-plan',
};
const planGap: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-gap',
  bodyFile: 'bodies/0.md',
};

describe('the gate stage: unit tests generated from this BDD description: Given a result with a push and a plan-gap hand-off, When the finish reaches the gate stage, Then the run ends as a defect and no gate runs (GST-01)', () => {
  it('[GST-01] a plan-gap hand-off that reaches the gates ends the run as a defect with no gate run (invalid)', async () => {
    const seed: FinishSeed = {
      state: 'red',
      effects: [{ kind: 'push' }, planGap, backToPlan],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, { 'bodies/0.md': 'The plan has a gap.' });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '').toContain(
      'cause: defect: a plan-gap hand-off reached the gates',
    );
    expect(bench.exec.calls.some((call) => call.args[0] === 'preflight')).toBe(false);
  });
});
