import { err, fakeClock, op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { insideBy, opMeter, opTimesOf, STEP_SPANS_MAX, timedBy } from '../src/op-times.ts';
import { StateError } from '../src/index.ts';

function rig() {
  const clock = fakeClock({ now: 1000, sleep: 'virtual' });
  const spend = (ms: number) =>
    op('spend')(async () => {
      await clock.advance(ms);
      return ms;
    });
  return { clock, meter: opMeter(() => clock.now()), spend };
}

describe('operation times: unit tests generated from this BDD description: Given a meter over a clock, When named operations run through it, Then each name holds the sum of its times and the value passes through (OPT-01); When an operation fails, Then its time is counted and the failure passes through (OPT-02); When the clock goes back, Then no time is negative (OPT-03); When no meter is given, Then the work runs as it is (OPT-04); When the times are taken, Then each step has its offset from the start of the meter, and a step inside another one is placed and not summed (OPT-05); When there are more steps than the limit, Then the sums go on and the list stops (OPT-06)', () => {
  it('[OPT-01] the times of one name add up and the total is the wall time (valid)', async () => {
    const { clock, meter, spend } = rig();
    const first = await run(meter.timed('read', spend(20)));
    await run(meter.timed('read', spend(5)));
    await clock.advance(100);
    await run(meter.timed('write', spend(7)));
    expect(first).toMatchObject({ kind: 'ok', value: 20 });
    expect(meter.steps()).toStrictEqual({ read: 25, write: 7 });
    expect(meter.totalMs()).toBe(132);
  });

  it('[OPT-02] a failed operation keeps its error and its time (exceptional)', async () => {
    const { clock, meter } = rig();
    const error = new StateError({ message: 'no', file: 'f', problems: [] });
    const failing = async () => {
      await clock.advance(9);
      return err(error);
    };
    expect(await run(meter.timed('broken', failing))).toMatchObject({ kind: 'failure', error });
    expect(meter.steps()).toStrictEqual({ broken: 9 });
  });

  it('[OPT-03] a clock that goes back gives zero (invalid)', async () => {
    const { clock, meter } = rig();
    await clock.setTime(10);
    meter.add('odd', -5);
    expect(meter.steps()).toStrictEqual({ odd: 0 });
    expect(meter.totalMs()).toBe(0);
  });

  it('[OPT-04] with no meter the work itself comes back (valid)', () => {
    const { spend } = rig();
    const work = spend(1);
    expect(timedBy(undefined, 'x', work)).toBe(work);
    expect(insideBy(undefined, 'x', work)).toBe(work);
  });

  it('[OPT-05] each step has its place, and a step inside another is placed and not summed (valid)', async () => {
    const { clock, meter, spend } = rig();
    await clock.advance(10);
    await run(meter.timed('order', insideBy(meter, 'order:tree', spend(20))));
    meter.add('result-wait', 50);
    expect(opTimesOf(meter)).toStrictEqual({
      totalMs: 30,
      from: 1000,
      steps: { order: 20, 'result-wait': 50 },
      spans: [
        ['order:tree', 10, 20],
        ['order', 10, 20],
        ['result-wait', -20, 50],
      ],
    });
  });

  it('[OPT-06] a meter with too many steps keeps its sums and a bounded list (exceptional)', () => {
    const { meter } = rig();
    for (let step = 0; step <= STEP_SPANS_MAX; step += 1) meter.add('one', 1);
    expect(meter.steps()).toStrictEqual({ one: STEP_SPANS_MAX + 1 });
    expect(meter.spans()).toHaveLength(STEP_SPANS_MAX);
  });
});
