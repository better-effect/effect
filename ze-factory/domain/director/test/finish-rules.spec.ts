import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BODY = 'bodies/0.md';
const APPROVE: ResultEffect = {
  kind: 'swap-state-label',
  from: 'plan-review',
  to: 'red',
  row: 'plan-approve',
};

function seedOf(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'plan-review',
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    effects: [APPROVE],
    ...patch,
  };
}

async function finished(seed: FinishSeed) {
  const bench: FinishBench = finishBench(seed);
  await prepareFiles(bench, seed, { [BODY]: `Closes #${String(SAMPLE_ISSUE)}` });
  const end = await runFinish(bench);
  return { bench, end };
}

describe('result rules first: unit tests generated from this BDD description: Given a result that breaks a rule which needs no network, When the finish starts, Then the follow-up is written with no call to the tracker and no remote read (FRU-01); When the result keeps the rules, Then the ownership is still checked before any effect (FRU-02); When the gate rounds are used up, Then the run fails as before (FRU-03); When the PR cap is reached too, Then the cap still ends the run (FRU-04)', () => {
  it('[FRU-01] a swap with no verification is refused with no tracker call and no remote read (valid)', async () => {
    const { bench, end } = await finished(seedOf());
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines.join(' ')).toContain('Describe the evidence in verification');
    expect(bench.tracker.calls).toStrictEqual([]);
    expect(bench.git.calls.filter((call) => call.method === 'remoteHead')).toStrictEqual([]);
  });

  it('[FRU-02] a result that keeps the rules still reads the owner first (valid)', async () => {
    const seed = seedOf({ noClaim: true, result: { verification: 'I read the plan.' } });
    const { bench, end } = await finished(seed);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'ownership-lost' } });
    expect(bench.followUps).toStrictEqual([]);
    expect(bench.tracker.issueOf(SAMPLE_ISSUE)?.labels).toContain('stage:plan-review');
  });

  it('[FRU-03] the refusal at the last round ends the run as failed (exceptional)', async () => {
    const { bench, end } = await finished(seedOf({ run: { gateRounds: 99 } }));
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[FRU-04] a reached PR cap wins over the refusal (invalid)', async () => {
    const { bench, end } = await finished(
      seedOf({
        state: 'red',
        effects: [{ kind: 'push' }, { kind: 'open-pr', draft: true, bodyFile: BODY }],
        result: { outcome: 'handed-off', releaseReason: 'waiting' },
        caps: { maxPrs: 1 },
        counters: { prsOpened: 1 },
      }),
    );
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'stopped' } });
    expect(bench.followUps).toStrictEqual([]);
  });
});
