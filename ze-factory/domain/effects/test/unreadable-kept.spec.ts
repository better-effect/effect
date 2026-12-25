import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { run } from '@better-effect/kernel';
import { CARRY_LIMIT_MS } from '../src/effect-known.ts';
import { runEffects } from '../src/effects.ts';
import { BUDGETS, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';

const settled: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'settled',
  bodyFile: 'bodies/settled.md',
};
const removeWait: ResultEffect = { kind: 'remove-label', label: 'wait:owner' };
const BODIES = {
  'bodies/settled.md': 'SETTLED by DL-27: answer-plan-findings.\nThe rule settles it.',
};

function benchOf(): Bench {
  return seedBench({
    state: 'plan',
    labels: ['stage:plan', 'wait:owner'],
    effects: [settled, removeWait],
  });
}

function failAfterComment(bench: Bench, cls: 'outage' | 'rate-limited' | 'unrecognized'): void {
  const moved: Promise<void>[] = [];
  bench.tracker.before('postComment', () => {
    moved.push(bench.clock.advance(CARRY_LIMIT_MS + 1));
    for (let n = 0; n < BUDGETS[cls]; n += 1) bench.tracker.failNext('dependencies', cls);
  });
}

describe('transient read outage in the effects phase: unit tests generated from this BDD description: Given a finished result whose effects are being applied, When the held item is too old and the read of the next effect fails with an outage or a rate limit after the budget, Then the run is kept with the text of the failure, a rate limit names itself as the cause, and the run resumes with the same result and does not end failed (UNR-01, UNR-02); When the read fails with a class that is no outage, Then the run ends failed with nothing lost (UNR-03); When the first read of the result fails with an outage, Then the run is kept before any write (UNR-04); When the kept run is resumed after the outage, Then only the open effects are written (UNR-05)', () => {
  it('[UNR-01] an outage in the read of the second effect keeps the run at that effect (valid)', async () => {
    const bench = benchOf();
    failAfterComment(bench, 'outage');
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'kept', index: 1, cause: 'snapshot-unreadable' });
    expect(bench.tracker.commentsOf(3562).filter((c) => c.body.startsWith('SETTLED'))).toHaveLength(
      1,
    );
  });

  it('[UNR-02] a rate limit in the read of the second effect keeps the run with the cause rate-limited and the text of the failure (valid)', async () => {
    const bench = benchOf();
    failAfterComment(bench, 'rate-limited');
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'kept', index: 1, cause: 'rate-limited' });
    expect(end.kind === 'kept' ? end.detail : undefined).toBeTruthy();
    expect(end.kind === 'kept' ? end.retry : '').toContain('rate-limited');
  });

  it('[UNR-03] a read that fails with an unrecognized class still ends failed after the first write (invalid)', async () => {
    const bench = benchOf();
    failAfterComment(bench, 'unrecognized');
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'failed', index: 1, cause: 'snapshot-unreadable' });
  });

  it('[UNR-04] an outage in the very first read keeps the run before any write (exceptional)', async () => {
    const bench = benchOf();
    for (let n = 0; n < BUDGETS.outage; n += 1) bench.tracker.failNext('dependencies', 'outage');
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'kept', index: 0, cause: 'snapshot-unreadable' });
    expect(bench.tracker.calls.some((call) => call.method === 'postComment')).toBe(false);
  });

  it('[UNR-05] a kept run that is resumed after the outage writes only the open effects (valid)', async () => {
    const bench = benchOf();
    failAfterComment(bench, 'outage');
    await runBench(bench, BODIES);
    const again = await run(runEffects(bench.deps, bench.input));
    expect(again).toMatchObject({ kind: 'ok', value: { kind: 'done', effectsDone: 2 } });
    expect(bench.tracker.calls.filter((call) => call.method === 'postComment')).toHaveLength(1);
    expect(bench.tracker.labelsOf(3562)).toStrictEqual(['stage:plan']);
  });
});
