import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const handoffSwap: ResultEffect = {
  kind: 'swap-state-label',
  from: 'plan',
  to: 'plan-review',
  row: 'plan-handoff',
};

async function started(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  return bench;
}

describe('finish rounds: unit tests generated from this BDD description: Given a run that has done some effects of an earlier result, When a later result is invalid by schema or by the transition table, Then the follow-up says how many effects stay done, and a run with no effect done says 0', () => {
  it('[FRP-01] an invalid schema in a later round keeps the done prefix in the follow-up (valid)', async () => {
    const bad = JSON.stringify({ version: 1, runId: 'x' });
    const bench = await started({
      state: 'plan',
      effects: [],
      resultText: bad,
      run: { effectsDone: 2 },
    });
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.effectsDone).toBe(2);
  });

  it('[FRP-02] a refusal of the transition table in a later round keeps the done prefix (invalid)', async () => {
    const bench = await started({
      state: 'plan',
      effects: [handoffSwap, handoffSwap],
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
      run: { effectsDone: 2 },
    });
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.effectsDone).toBe(2);
  });

  it('[FRP-03] a run with no effect done answers effectsDone 0 (exceptional)', async () => {
    const bad = JSON.stringify({ version: 1, runId: 'x' });
    const bench = await started({ state: 'plan', effects: [], resultText: bad });
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]).toMatchObject({ kind: 'refused', effectsDone: 0 });
  });
});
