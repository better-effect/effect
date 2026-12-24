import { describe, expect, it } from '@rstest/core';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import type { ContinueResult } from '@better-effect/zf-claims';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';

function pausedSeed(continued: ContinueResult): FinishSeed {
  return {
    state: 'plan',
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'paused', step: 'check' },
    continued,
  };
}

async function started(continued: ContinueResult): Promise<FinishBench> {
  const seed = pausedSeed(continued);
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  return bench;
}

function released(bench: FinishBench): readonly string[] {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith('RELEASED'));
}

function removals(bench: FinishBench): number {
  return bench.git.calls.filter((call) => call.method === 'removeWorktree').length;
}

describe('finish of a paused run whose continuation is refused: unit tests generated from this BDD description: Given a paused run that the finish continues, When the claims port gives continued, Then the finish gives continued with the new claim (FCR-01); When it refuses with held paused-run, Then the run ends failed with the cause continue-refused and the reason, the claim is released as stopped and the worktree stays (FCR-02), and a refusal for a no-run reason ends the same way (FCR-03); When it refuses with held new-claim, Then the finish writes nothing more and gives no-run (FCR-04)', () => {
  it('[FCR-01] a continued result gives continued with the new claim and releases nothing (valid)', async () => {
    const claimed = sampleClaimed();
    const bench = await started({ kind: 'continued', claimed });
    expect(await runFinish(bench)).toMatchObject({ kind: 'continued', claimed });
    expect(released(bench)).toStrictEqual([]);
  });

  it('[FCR-02] a refusal that holds the paused run ends it failed with continue-refused, releases it as stopped and keeps the worktree (invalid)', async () => {
    const bench = await started({
      kind: 'refused',
      why: 'not eligible: the label moved',
      held: 'paused-run',
      side: 'item',
    });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(released(bench)).toHaveLength(1);
    expect(released(bench)[0]).toContain('reason=stopped');
    expect(removals(bench)).toBe(0);
    const ended = bench.log.events.filter((event) => event.event === 'run-ended');
    expect(ended).toHaveLength(1);
    expect(ended[0]?.detail).toMatchObject({
      outcome: 'failed',
      cause: 'continue-refused: not eligible: the label moved',
    });
  });

  it('[FCR-03] a refusal of the director side with the reason no run ends the run the same way (exceptional)', async () => {
    const bench = await started({
      kind: 'refused',
      why: 'no run',
      held: 'paused-run',
      side: 'director',
    });
    expect(await runFinish(bench)).toMatchObject({ kind: 'finished' });
    expect(released(bench)[0]).toContain('reason=stopped');
    expect(
      bench.log.events.filter((event) => event.event === 'run-ended').map((event) => event.detail),
    ).toMatchObject([{ cause: 'continue-refused: no run' }]);
  });

  it('[FCR-04] a refusal that holds a new claim finishes nothing more: no release, no end event and no removal (exceptional)', async () => {
    const bench = await started({
      kind: 'refused',
      why: 'rejected',
      held: 'new-claim',
      side: 'item',
    });
    expect(await runFinish(bench)).toStrictEqual({ kind: 'no-run' });
    expect(released(bench)).toStrictEqual([]);
    expect(bench.log.events.filter((event) => event.event === 'run-ended')).toHaveLength(0);
    expect(removals(bench)).toBe(0);
  });
});
