import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { run } from '@better-effect/kernel';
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
  bench.tracker.before('postComment', () => {
    for (let n = 0; n < BUDGETS[cls]; n += 1) bench.tracker.failNext('dependencies', cls);
  });
}

describe('transient read outage in the effects phase: unit tests generated from this BDD description: Given a finished result whose effects are being applied, When a read of the next effect fails with an outage or a rate limit after the budget, Then the run is kept and resumes with the same result and does not end failed (UNR-01, UNR-02); When the read fails with a class that is no outage, Then the run ends failed with nothing lost (UNR-03); When the first read of the result fails with an outage, Then the run is kept before any write (UNR-04); When the kept run is resumed after the outage, Then only the open effects are written (UNR-05, UNR-07); and the end carries the class and the text of the failed read (UNR-06)', () => {
  it('[UNR-01] an outage in the read of the second effect keeps the run at that effect (valid)', async () => {
    const bench = benchOf();
    failAfterComment(bench, 'outage');
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'kept', index: 1, cause: 'snapshot-unreadable' });
    expect(bench.tracker.commentsOf(3562).filter((c) => c.body.startsWith('SETTLED'))).toHaveLength(
      1,
    );
  });

  it('[UNR-02] a rate limit in the read of the second effect keeps the run as well (valid)', async () => {
    const bench = benchOf();
    failAfterComment(bench, 'rate-limited');
    const end = await runBench(bench, BODIES);
    expect(end).toMatchObject({ kind: 'kept', index: 1, cause: 'snapshot-unreadable' });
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

  it('[UNR-06] the end of an unreadable snapshot carries the class and the text of the failed read in its detail (exceptional)', async () => {
    const kept = benchOf();
    failAfterComment(kept, 'outage');
    const keptEnd = await runBench(kept, BODIES);
    expect(keptEnd.kind === 'kept' ? keptEnd.detail : '').toMatch(/^outage: \S/u);
    const failed = benchOf();
    failAfterComment(failed, 'unrecognized');
    const failedEnd = await runBench(failed, BODIES);
    expect(failedEnd.kind === 'failed' ? failedEnd.detail : '').toMatch(/^unrecognized: \S/u);
  });

  it('[UNR-07] [regression] an outage in the read of effect 2 of 3, then recovery, applies each effect once with no second comment (valid)', async () => {
    const bench = seedBench({
      state: 'plan',
      labels: ['stage:plan', 'wait:owner'],
      effects: [
        settled,
        removeWait,
        { kind: 'comment', on: 'issue', marker: 'none', bodyFile: 'bodies/note.md' },
      ],
    });
    const bodies = { ...BODIES, 'bodies/note.md': 'NOTE the owner answered.' };
    failAfterComment(bench, 'outage');
    const first = await runBench(bench, bodies);
    expect(first).toMatchObject({ kind: 'kept', index: 1, cause: 'snapshot-unreadable' });
    expect(bench.tracker.labelsOf(3562)).toStrictEqual(['stage:plan', 'wait:owner']);
    const again = await run(runEffects(bench.deps, bench.input));
    expect(again).toMatchObject({ kind: 'ok', value: { kind: 'done', effectsDone: 3 } });
    const posted = bench.tracker.commentsOf(3562).map((comment) => comment.body.split(' ')[0]);
    expect(posted.filter((word) => word === 'SETTLED')).toHaveLength(1);
    expect(posted.filter((word) => word === 'NOTE')).toHaveLength(1);
    expect(bench.tracker.labelsOf(3562)).toStrictEqual(['stage:plan']);
  });
});
