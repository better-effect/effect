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

function inWaits(
  seeded: Bench,
  steps: readonly (() => void)[],
): { readonly bench: Bench; readonly waits: () => number } {
  let count = 0;
  const wait = (): number => {
    steps[count]?.();
    count += 1;
    return 0;
  };
  return { bench: { ...seeded, deps: { ...seeded.deps, wait } }, waits: () => count };
}

function countOf(bench: Bench, method: string): number {
  return bench.tracker.calls.filter((call) => call.method === method).length;
}

function swapBench(): Bench {
  return seedBench(reviewSeed(SWAP_RESULT));
}

function halfSwap(
  failedAdds: number,
  inSecondWait: (seeded: Bench) => void = () => undefined,
): ReturnType<typeof inWaits> {
  const seeded = swapBench();
  seeded.tracker.failNext('swapLabel', 'outage');
  for (let n = 0; n < failedAdds; n += 1) seeded.tracker.failNext('addLabel', 'outage');
  return inWaits(seeded, [
    () => {
      seeded.tracker.setLabels(ISSUE, []);
    },
    () => {
      inSecondWait(seeded);
    },
  ]);
}

describe('the check after a retry wait', () => {
  const classes: readonly (readonly [string, FailureClass])[] = [
    ['RAW-01', 'rate-limited'],
    ['RAW-02', 'outage'],
    ['RAW-03', 'ambiguous-write'],
  ];
  for (const [id, cls] of classes) {
    it(`[${id}] [regression] a run that takes the item in the wait after ${cls} ends the effect ownership-lost with one write (exceptional)`, async () => {
      const seeded = seedBench({ state: 'plan', effects: [note] });
      const bench = duringWait(seeded, () => {
        otherClaims(seeded);
      });
      bench.tracker.failNext('postComment', cls, { applied: false });
      expect(await runBench(bench, NOTE)).toMatchObject({ kind: 'ownership-lost', index: 0 });
      expect(countOf(bench, 'postComment')).toBe(1);
    });
  }

  it('[RAW-04] [regression] a run that still holds the item writes again after the wait (valid)', async () => {
    const bench = duringWait(seedBench({ state: 'plan', effects: [note] }), () => undefined);
    bench.tracker.failNext('postComment', 'rate-limited');
    expect(await runBench(bench, NOTE)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(countOf(bench, 'postComment')).toBe(2);
  });

  it('[RAW-05] [regression] a swap whose source label is still there is sent again (valid)', async () => {
    const bench = duringWait(swapBench(), () => undefined);
    bench.tracker.failNext('swapLabel', 'outage');
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 4 });
    expect(countOf(bench, 'swapLabel')).toBe(2);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:green']);
  });

  it('[RAW-06] [regression] a swap that landed before an outage of the read after it is done with one write (exceptional)', async () => {
    const bench = duringWait(swapBench(), () => undefined);
    bench.tracker.failNext('swapLabel', 'outage', { applied: true });
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 4 });
    expect(countOf(bench, 'swapLabel')).toBe(1);
  });

  for (const cls of ['ambiguous-write', 'rate-limited'] as const) {
    it(`[RAW-07] [regression] a person who sets another stage label in the wait after ${cls} keeps that label, and the run ends failed (exceptional)`, async () => {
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

  it('[RAW-08] [regression] stage labels that cannot be read after the wait end the swap with no second write (exceptional)', async () => {
    const seeded = swapBench();
    const bench = duringWait(seeded, () => {
      for (let n = 0; n < 3; n += 1) seeded.tracker.failNext('issue', 'outage');
    });
    bench.tracker.failNext('swapLabel', 'outage');
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'kept', cause: 'outage' });
    expect(countOf(bench, 'swapLabel')).toBe(1);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:code-review']);
  });

  it('[RAW-09] [regression] a swap whose remove landed and whose add did not is finished with one add and no second swap (exceptional)', async () => {
    const seeded = swapBench();
    const bench = duringWait(seeded, () => {
      seeded.tracker.setLabels(ISSUE, ['priority:P1']);
    });
    bench.tracker.failNext('swapLabel', 'outage');
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 4 });
    expect(countOf(bench, 'swapLabel')).toBe(1);
    expect(countOf(bench, 'addLabel')).toBe(1);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['priority:P1', 'stage:green']);
  });

  it('[RAW-10] [regression] the add of a half swap that fails once is tried again and lands (exceptional)', async () => {
    const { bench } = halfSwap(1);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 4 });
    expect(countOf(bench, 'swapLabel')).toBe(1);
    expect(countOf(bench, 'addLabel')).toBe(2);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:green']);
  });

  it('[RAW-12] [regression] a person who sets a stage label in the wait after a failed add keeps that label, and the run ends failed (exceptional)', async () => {
    const { bench, waits } = halfSwap(1, (seeded) => {
      seeded.tracker.setLabels(ISSUE, ['stage:plan']);
    });
    expect(await runBench(bench, BODIES)).toMatchObject({
      kind: 'failed',
      index: 3,
      cause: 'invalid-transition',
    });
    expect(waits()).toBe(2);
    expect(countOf(bench, 'swapLabel')).toBe(1);
    expect(countOf(bench, 'addLabel')).toBe(1);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:plan']);
  });

  it('[RAW-13] [regression] the first swap counts in the budget of the add, so a half swap ends after two failed adds (exceptional)', async () => {
    const { bench, waits } = halfSwap(2);
    expect(await runBench(bench, BODIES)).toMatchObject({
      kind: 'kept',
      index: 3,
      cause: 'outage',
    });
    expect(waits()).toBe(2);
    expect(countOf(bench, 'swapLabel')).toBe(1);
    expect(countOf(bench, 'addLabel')).toBe(2);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual([]);
  });

  for (const cls of ['rate-limited', 'outage'] as const) {
    it(`[RAW-14] [regression] a run that takes the item in the first wait after ${cls} of a swap ends it ownership-lost with no second write (exceptional)`, async () => {
      const seeded = swapBench();
      const { bench, waits } = inWaits(seeded, [
        () => {
          otherClaims(seeded);
        },
      ]);
      bench.tracker.failNext('swapLabel', cls, { applied: false });
      expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'ownership-lost', index: 3 });
      expect(waits()).toBe(1);
      expect(countOf(bench, 'swapLabel')).toBe(1);
      expect(countOf(bench, 'addLabel')).toBe(0);
      expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:code-review']);
    });
  }

  const takeovers: readonly (readonly [string, readonly string[]])[] = [
    ['the source label still there', ['stage:code-review']],
    ['no stage label left', ['priority:P1']],
  ];
  for (const [what, labels] of takeovers) {
    it(`[RAW-11] a run that takes the item while the label read waits, with ${what}, ends the swap ownership-lost with no second write (exceptional)`, async () => {
      const seeded = swapBench();
      const { bench, waits } = inWaits(seeded, [
        () => {
          seeded.tracker.setLabels(ISSUE, labels);
          seeded.tracker.failNext('issue', 'outage');
        },
        () => {
          otherClaims(seeded);
        },
      ]);
      bench.tracker.failNext('swapLabel', 'outage');
      expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'ownership-lost', index: 3 });
      expect(waits()).toBe(2);
      expect(countOf(bench, 'swapLabel')).toBe(1);
      expect(countOf(bench, 'addLabel')).toBe(0);
      expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(labels);
    });
  }
});
