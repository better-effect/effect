import { describe, expect, it } from '@rstest/core';
import type { FailureClass, ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import { BODIES, GOOD_STATUS, review, reviewSeed, status, swap, verdict } from './review-kit.ts';

const ISSUE = SAMPLE_ISSUE;
const OTHER_RUN = 'someone/else/slot@20261218T095500Z';
const note: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'none',
  bodyFile: 'bodies/0.md',
};
const NOTE = { 'bodies/0.md': 'a note' };
const SWAP_RESULT: readonly ResultEffect[] = [review, verdict, status(GOOD_STATUS), swap];

function otherClaims(bench: Bench): void {
  bench.tracker.addComment(ISSUE, {
    ...claimComment(950, OTHER_RUN),
    author: 'someone',
    createdAt: '2026-12-18T10:00:30Z',
    updatedAt: '2026-12-18T10:00:30Z',
  });
}

function duringWait(bench: Bench, then: () => void): Bench {
  let waited = false;
  const wait = (): number => {
    if (!waited) then();
    waited = true;
    return 0;
  };
  return { ...bench, deps: { ...bench.deps, wait } };
}

function countOf(bench: Bench, method: string): number {
  return bench.tracker.calls.filter((call) => call.method === method).length;
}

function swapBench(): Bench {
  return seedBench(reviewSeed(SWAP_RESULT));
}

describe('the check after a retry wait: unit tests generated from this BDD description: Given a write that failed and waits for its next try, When the wait ends, Then the owner is read again for each failure class (RAW-01 to RAW-04), and a swap reads the stage labels again: it goes on when the source label is there (RAW-05), it is done when the first try landed (RAW-06), it stops with no second write when the source label is gone (RAW-07), and it stops when the labels cannot be read (RAW-08)', () => {
  const classes: readonly (readonly [string, FailureClass])[] = [
    ['RAW-01', 'rate-limited'],
    ['RAW-02', 'outage'],
    ['RAW-03', 'ambiguous-write'],
  ];
  for (const [id, cls] of classes) {
    it(`[${id}] a run that takes the item in the wait after ${cls} ends the effect ownership-lost with one write (exceptional)`, async () => {
      const seeded = seedBench({ state: 'plan', effects: [note] });
      const bench = duringWait(seeded, () => {
        otherClaims(seeded);
      });
      bench.tracker.failNext('postComment', cls, { applied: false });
      expect(await runBench(bench, NOTE)).toMatchObject({ kind: 'ownership-lost', index: 0 });
      expect(countOf(bench, 'postComment')).toBe(1);
    });
  }

  it('[RAW-04] a run that still holds the item writes again after the wait (valid)', async () => {
    const bench = duringWait(seedBench({ state: 'plan', effects: [note] }), () => undefined);
    bench.tracker.failNext('postComment', 'rate-limited');
    expect(await runBench(bench, NOTE)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(countOf(bench, 'postComment')).toBe(2);
  });

  it('[RAW-05] a swap whose source label is still there is sent again (valid)', async () => {
    const bench = duringWait(swapBench(), () => undefined);
    bench.tracker.failNext('swapLabel', 'outage');
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 4 });
    expect(countOf(bench, 'swapLabel')).toBe(2);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:green']);
  });

  it('[RAW-06] a swap that landed before an outage of the read after it is done with one write (exceptional)', async () => {
    const bench = duringWait(swapBench(), () => undefined);
    bench.tracker.failNext('swapLabel', 'outage', { applied: true });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 4 });
    expect(countOf(bench, 'swapLabel')).toBe(1);
  });

  for (const cls of ['ambiguous-write', 'rate-limited'] as const) {
    it(`[RAW-07] a person who sets another stage label in the wait after ${cls} keeps that label, and the run ends failed (exceptional)`, async () => {
      const seeded = swapBench();
      const bench = duringWait(seeded, () => {
        seeded.tracker.setLabels(ISSUE, ['stage:plan']);
      });
      bench.tracker.failNext('swapLabel', cls, { applied: false });
      const end = await runBench(bench, BODIES);
      expect(end).toMatchObject({ kind: 'failed', cause: 'invalid-transition' });
      expect(end.kind === 'failed' ? end.detail : '').toContain('stage:code-review is gone');
      expect(countOf(bench, 'swapLabel')).toBe(1);
      expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:plan']);
    });
  }

  it('[RAW-08] stage labels that cannot be read after the wait end the swap with no second write (exceptional)', async () => {
    const seeded = swapBench();
    const bench = duringWait(seeded, () => {
      for (let n = 0; n < 3; n += 1) seeded.tracker.failNext('issue', 'outage');
    });
    bench.tracker.failNext('swapLabel', 'outage');
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'blocked', cause: 'outage' });
    expect(countOf(bench, 'swapLabel')).toBe(1);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:code-review']);
  });
});
