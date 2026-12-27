import { describe, expect, it } from '@rstest/core';
import {
  agentMsOf,
  freshTiming,
  isoSecondsOf,
  roundClosed,
  roundOpened,
  secondsOf,
  stepSpansOf,
  withGates,
  withOrder,
  withStep,
  withWait,
} from '../src/index.ts';
import type { RunTiming } from '../src/index.ts';

const T0 = Date.UTC(2026, 11, 21, 18, 15, 2);
const AT = (seconds: number): string => new Date(T0 + seconds * 1000).toISOString();

const SPAN = (from: number, to: number) => ({ from: T0 + from * 1000, to: T0 + to * 1000 });

describe('run timing: unit tests generated from this BDD description: Given the timing of a run, When a step, a round, a wait or a gate time is added, Then the sums and the step spans are whole seconds in order, a repeated step adds no entry, and a run with no timing stays without one', () => {
  it('[ADTI-01] withStep adds a new step with its time and adds no entry for a repeated step (valid)', () => {
    const first = freshTiming('claim-an-item', AT(0));
    expect(first.steps).toStrictEqual([{ step: 'claim-an-item', at: AT(0) }]);
    const second = withStep(first, 'write-the-code', AT(9));
    expect(second?.steps).toStrictEqual([
      { step: 'claim-an-item', at: AT(0) },
      { step: 'write-the-code', at: AT(9) },
    ]);
    expect(withStep(second, 'write-the-code', AT(30))).toBe(second);
    expect(withStep(second, 'claim-an-item', AT(40))?.steps).toHaveLength(3);
  });

  it('[ADTI-02] roundOpened twice keeps the first time, roundClosed adds the span, and agentMsOf adds an open round (valid)', () => {
    const base = freshTiming('claim-an-item', AT(0));
    const opened = roundOpened(base, AT(10));
    expect(opened?.roundSentAt).toBe(AT(10));
    expect(roundOpened(opened, AT(20))).toBe(opened);
    expect(agentMsOf(opened, T0 + 25_000)).toBe(15_000);
    const closed = roundClosed(opened, T0 + 70_000);
    expect(closed).toMatchObject({ roundSentAt: null, agentMs: 60_000 });
    expect(roundClosed(closed, T0 + 99_000)).toBe(closed);
    const again = roundOpened(closed, AT(100));
    expect(agentMsOf(again, T0 + 130_000)).toBe(90_000);
    expect(withWait(withWait(base, SPAN(0, 40)), SPAN(50, 105))?.heavyWaitMs).toBe(95_000);
    expect(withGates(withGates(base, 100_000, 'clean-room'), 144_000, undefined)).toMatchObject({
      gatesMs: 244_000,
      refusedGate: 'clean-room',
    });
    expect(withOrder(base, AT(-60), 2)).toMatchObject({ stageSince: AT(-60), round: 2 });
  });

  it('[ADTI-03] step spans run from the time of a step to the time of the next, and the last one to the end (valid)', () => {
    const steps = [
      { step: 'claim-an-item', at: AT(0) },
      { step: 'write-the-code', at: AT(9) },
    ];
    expect(stepSpansOf(steps, T0 + 1_595_000)).toStrictEqual([
      { step: 'claim-an-item', seconds: 9 },
      { step: 'write-the-code', seconds: 1586 },
    ]);
    expect(stepSpansOf([], T0)).toStrictEqual([]);
    expect(isoSecondsOf(T0)).toBe('2026-12-21T18:15:02Z');
    expect(secondsOf(1_499)).toBe(1);
    expect(secondsOf(1_500)).toBe(2);
  });

  it('[ADTI-04] every helper returns undefined for an undefined timing, and freshTiming starts one (invalid)', () => {
    expect(withStep(undefined, 'a', AT(0))).toBeUndefined();
    expect(roundOpened(undefined, AT(0))).toBeUndefined();
    expect(roundClosed(undefined, T0)).toBeUndefined();
    expect(withWait(undefined, SPAN(0, 5))).toBeUndefined();
    expect(withGates(undefined, 5, 'preflight')).toBeUndefined();
    expect(withOrder(undefined, null, null)).toBeUndefined();
    expect(agentMsOf(undefined, T0)).toBeUndefined();
    expect(freshTiming('a', AT(0)).agentMs).toBe(0);
  });

  it('[ADTI-05] a time after the end, a bad ISO text and a negative wait give 0 seconds, never a negative (exceptional)', () => {
    expect(stepSpansOf([{ step: 'a', at: AT(50) }], T0 + 10_000)).toStrictEqual([
      { step: 'a', seconds: 0 },
    ]);
    expect(stepSpansOf([{ step: 'a', at: 'not a time' }], T0)).toStrictEqual([
      { step: 'a', seconds: 0 },
    ]);
    expect(secondsOf(-5)).toBe(0);
    expect(secondsOf(Number.NaN)).toBe(0);
    const base = freshTiming('a', AT(0));
    expect(withWait(base, SPAN(5, 0))?.heavyWaitMs).toBe(0);
    expect(roundClosed(roundOpened(base, AT(50)), T0 + 10_000)?.agentMs).toBe(0);
    expect(roundClosed(roundOpened(base, 'bad'), T0 + 10_000)?.agentMs).toBe(0);
  });

  it('[ADTI-06] waits at the same time count once, in each order, and the spans that touch are kept as one (valid)', () => {
    const spans = [SPAN(0, 10), SPAN(20, 30), SPAN(5, 25), SPAN(8, 12)];
    for (const order of [spans, spans.toReversed()]) {
      let timing: RunTiming | undefined = freshTiming('a', AT(0));
      for (const span of order) timing = withWait(timing, span);
      expect(timing).toMatchObject({ heavyWaitMs: 30_000, waits: [SPAN(0, 30)] });
    }
  });

  it('[ADTI-07] a wait that began before the claim counts from the claim, and one that ended before it adds nothing (exceptional)', () => {
    const base = freshTiming('a', AT(0));
    expect(withWait(base, SPAN(-60, 10))?.heavyWaitMs).toBe(10_000);
    expect(withWait(base, SPAN(-60, -10))).toBe(base);
  });

  it('[ADTI-08] a record of an older runner with a sum and no spans keeps its sum and adds the new waits (exceptional)', () => {
    const old = { ...freshTiming('a', AT(0)), heavyWaitMs: 7000 };
    const once = withWait(old, SPAN(10, 20));
    expect(once?.heavyWaitMs).toBe(17_000);
    expect(withWait(once, SPAN(10, 20))?.heavyWaitMs).toBe(17_000);
  });
});
