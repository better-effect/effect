import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { cpuControl, mostLanesOf } from '../src/cpu-control.ts';
import type { CpuRule, CpuView } from '../src/cpu-control.ts';

const RULE: CpuRule = {
  busyShare: 0.9,
  band: 0.05,
  everySeconds: 3,
  maxLanes: 24,
  minFreeMemoryPercent: 10,
  eventEverySeconds: 60,
  cores: 16,
  startLanes: 8,
};
const STEP_MS = 3000;

function rigOf(rule: Partial<CpuRule> = {}) {
  const machine = { share: 0.5, freeMemory: 0.6, broken: false };
  let busy = 0;
  let total = 0;
  let now = 0;
  const control = cpuControl(
    { ...RULE, ...rule },
    {
      times: () => (machine.broken ? panic(new Error('no times')) : { busy, total }),
      freeMemory: () => machine.freeMemory,
    },
  );
  const full = (lanes: number): CpuView => ({ running: lanes, waiting: 5 });
  const step = (view: (lanes: number) => CpuView = full, ms = STEP_MS) => {
    const { lanes } = control.lanesAt(now, full(0));
    now += ms;
    total += ms;
    busy += ms * machine.share;
    return control.lanesAt(now, view(lanes));
  };
  const steps = (count: number, view?: (lanes: number) => CpuView): readonly number[] =>
    Array.from({ length: count }, () => step(view).lanes);
  return { machine, control, step, steps };
}

describe('the width by the CPU use: unit tests generated from this BDD description: Given a target of 0.9 with a band of 0.05 and a sample each 3 seconds, When jobs wait and the cores are idle, Then two samples in a row add lanes, more when more is idle, up to the most lanes (HVQ-180), a use inside the band, no waiting job and a free lane keep the width (HVQ-181), a use over the band takes one lane away after two samples and never the last one (HVQ-182), a use that jumps up and down does not move the width (HVQ-183), short memory halves the width at once (HVQ-184), an event holds the samples and the widths, not more often than its key says (HVQ-185), and times that cannot be read, that stand still or that are old change nothing (HVQ-186)', () => {
  it('[HVQ-180] idle cores with waiting jobs add lanes after two samples, up to the most (valid)', () => {
    const { machine, steps } = rigOf();
    expect(steps(2)).toStrictEqual([8, 11]);
    machine.share = 0.84;
    expect(steps(2)).toStrictEqual([11, 12]);
    machine.share = 0;
    expect(steps(20).at(-1)).toBe(24);
    expect(mostLanesOf({ cores: 16 })).toBe(16);
  });

  it('[HVQ-181] a use in the band, an empty queue and a free lane keep the width (invalid)', () => {
    const inBand = rigOf();
    inBand.machine.share = 0.9;
    expect(inBand.steps(5)).toStrictEqual([8, 8, 8, 8, 8]);
    const idle = rigOf();
    expect(idle.steps(5, (running) => ({ running, waiting: 0 })).at(-1)).toBe(8);
    expect(idle.steps(5, () => ({ running: 3, waiting: 2 })).at(-1)).toBe(8);
  });

  it('[HVQ-182] a use over the band takes one lane after two samples and leaves the last lane (valid)', () => {
    const { machine, steps } = rigOf();
    machine.share = 1;
    expect(steps(4)).toStrictEqual([8, 7, 7, 6]);
    expect(steps(40).at(-1)).toBe(1);
  });

  it('[HVQ-183] a use that jumps over and under the target does not move the width (invalid)', () => {
    const { machine, step } = rigOf();
    const seen = Array.from({ length: 10 }, (_each, at) => {
      machine.share = at % 2 === 0 ? 1 : 0.5;
      return step().lanes;
    });
    expect(seen).toStrictEqual(seen.map(() => 8));
  });

  it('[HVQ-184] short memory halves the width at the first sample (exceptional)', () => {
    const { machine, step } = rigOf();
    machine.freeMemory = 0.05;
    expect(step()).toMatchObject({ lanes: 4, by: 'memory' });
  });

  it('[HVQ-185] the event holds the samples since the last event (valid)', () => {
    const { step } = rigOf({ eventEverySeconds: 6 });
    const details = [step(), step(), step()].map(({ detail }) => detail);
    expect(details[0]).toMatchObject({ target: 0.9, busy: [0.5], freeMemoryPercent: 60 });
    expect(details[1]).toBeUndefined();
    expect(details[2]).toMatchObject({ busy: [0.5, 0.5], widths: [11, 11], waiting: 5 });
  });

  it('[HVQ-186] times that fail, stand still or are too old do not move the width (exceptional)', () => {
    const { machine, control, step, steps } = rigOf();
    machine.broken = true;
    expect(step()).toStrictEqual({ lanes: 8, by: 'unread' });
    machine.broken = false;
    expect(step(undefined, 60_000).lanes).toBe(8);
    expect(control.lanesAt(1e9, { running: 8, waiting: 5 }).lanes).toBe(8);
    expect(control.lanesAt(1e9 + STEP_MS, { running: 8, waiting: 5 }).lanes).toBe(8);
    expect(steps(1)).toHaveLength(1);
  });
});
