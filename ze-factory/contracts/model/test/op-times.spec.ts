import { err, fakeClock, op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { opMeter, timedBy } from '../src/op-times.ts';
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

describe('operation times: unit tests generated from this BDD description: Given a meter over a clock, When named operations run through it, Then each name holds the sum of its times and the value passes through (OPT-01); When an operation fails, Then its time is counted and the failure passes through (OPT-02); When the clock goes back, Then no time is negative (OPT-03); When no meter is given, Then the work runs as it is (OPT-04)', () => {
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
    await clock.set(10);
    meter.add('odd', -5);
    expect(meter.steps()).toStrictEqual({ odd: 0 });
    expect(meter.totalMs()).toBe(0);
  });

  it('[OPT-04] with no meter the work itself comes back (valid)', () => {
    const { spend } = rig();
    const work = spend(1);
    expect(timedBy(undefined, 'x', work)).toBe(work);
  });
});
