import { describe, expect, it } from '@rstest/core';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishSeed } from '../src/testkit/finish-bench.ts';

function seedOf(cause: string, patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'green',
    effects: [],
    result: { outcome: 'blocked', releaseReason: 'blocked', cause },
    ...patch,
  };
}

async function finished(seed: FinishSeed) {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  const end = await runFinish(bench);
  return { bench, end };
}

function traceOf(bench: Awaited<ReturnType<typeof finished>>['bench']): string {
  return (
    bench.tracker.commentsOf(SAMPLE_ISSUE).find((comment) => comment.body.startsWith('TRACE'))
      ?.body ?? ''
  );
}

describe('the environment exit: unit tests generated from this BDD description. Given a blocked result with a cause that starts with environment: and no record, When the finish takes it, Then the run ends blocked with no follow-up, the trace class is environment, the item gets a cooldown and no failure count, and no slot failure counts (ENVX-01); When the cause only mentions the environment, Then the record is still needed and the model gets a follow-up (ENVX-02); When the run held failure counts before, Then the exit leaves them as they were (ENVX-03); When the result carries a push, Then the intake still refuses it (ENVX-04)', () => {
  it('[ENVX-01] a blocked result with the cause environment: and no record ends blocked, gets the trace class environment and a cooldown with no failure (valid)', async () => {
    const { bench, end } = await finished(seedOf('environment: EPERM on ::1:3000'));
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'blocked' } });
    expect(bench.followUps).toStrictEqual([]);
    expect(traceOf(bench)).toContain('environment');
    expect(bench.cell.get().cooldowns[0]).toMatchObject({ issue: SAMPLE_ISSUE, failures: 0 });
    expect(bench.cell.get().slots[0]?.failedInRow).toBe(0);
  });

  it('[ENVX-02] a blocked result whose cause only mentions the environment still needs its record, and the model gets one follow-up (invalid)', async () => {
    const { bench, end } = await finished(seedOf('the environment of the machine is wrong'));
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines.join('\n')).toContain('blocked needs its record');
  });

  it('[ENVX-03] an environment exit after earlier failures leaves their count as it was and adds none (exceptional)', async () => {
    const seed = seedOf('environment: the pnpm signature check failed');
    const bench = finishBench(seed);
    await prepareFiles(bench, seed);
    await bench.cell.update((state) => ({
      ...state,
      cooldowns: [
        {
          issue: SAMPLE_ISSUE,
          until: '2026-12-18T10:00:00Z',
          why: 'result-invalid',
          failures: 1,
          failedAt: '2026-12-18T09:00:00Z',
          stage: 'green',
        },
      ],
    }))({});
    await runFinish(bench);
    expect(bench.cell.get().cooldowns[0]).toMatchObject({ failures: 1 });
  });

  it('[ENVX-04] an environment exit with a push in the result is refused: a blocked result has no push (invalid)', async () => {
    const seed = seedOf('environment: x', { effects: [{ kind: 'push' }] });
    const { bench, end } = await finished(seed);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines.join('\n')).toContain('a blocked result has no push');
  });
});
