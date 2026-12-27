import { describe, expect, it } from '@rstest/core';
import { DEFAULT_TUNING, holdPolicyOf, probeStarted, startedHold } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

async function endedWith(cause: string): Promise<FinishBench> {
  const seed: FinishSeed = {
    state: 'plan',
    effects: [],
    result: { outcome: 'completed', releaseReason: 'done' },
  };
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  const vendor = bench.cell.get().slots[0]?.vendor ?? '';
  const key = { scope: `vendor:${vendor}`, cause: 'provider-limited' } as const;
  const policy = holdPolicyOf(DEFAULT_TUNING.breakers, key.scope, key.cause);
  const started = startedHold([], { ...key, evidence: 'usage-limit', now: SAMPLE_TIME, policy });
  await bench.cell.update((state) => ({ ...state, holds: probeStarted(started, key) }))({});
  await runFinish(bench, { from: 'release', outcome: 'failed', cause });
  return bench;
}

describe('the end of a dead session: unit tests generated from this BDD description: Given a run that ends as failed while the hold of its vendor is probed, When the cause is agent-error, Then the claim is released, the trace names the cause and the hold keeps its attempt, and When the cause is provider-wait, Then the probe failed', () => {
  it('[FAE-01] agent-error releases the item, names the cause in the trace and leaves the probe of the vendor open (valid)', async () => {
    const bench = await endedWith('agent-error');
    const trace = bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '';
    expect(trace).toContain('cause: agent-error');
    expect(trace).toContain('class=harness-exited');
    expect(bench.cell.get().slots[0]?.run).toBeNull();
    expect(bench.cell.get().holds?.[0]).toMatchObject({ attempt: 1, probing: true });
  });

  it('[FAE-02] provider-wait is a statement about the vendor, so the probe failed and the wait grows (exceptional)', async () => {
    const bench = await endedWith('provider-wait');
    expect(bench.cell.get().holds?.[0]).toMatchObject({ attempt: 2, probing: false });
  });
});
