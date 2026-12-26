import { describe, expect, it } from '@rstest/core';
import type { CpuTargetConfig } from '@better-effect/zf-model';
import { shareOf } from '../src/group-share.ts';
import { JOB_MS, cpuRig, requestOf } from './support/cpu-rig.ts';

const WIDTHS = { long: 3, short: 5, prepare: 5 };
const NONE = { running: 0, waiting: 0 };
const TARGET: CpuTargetConfig = {
  busyShare: 0.9,
  band: 0.05,
  everySeconds: 3,
  maxLanes: 24,
  minFreeMemoryPercent: 10,
  eventEverySeconds: 60,
};

describe('the lanes that follow the CPU: unit tests generated from this BDD description: Given a total of lanes, Then a group uses what the others leave and keeps its own part when they want more (HVQ-190); Given idle cores and many waiting jobs, When the queue has a CPU target, Then more jobs run than the fixed width and an event tells it, and with no target the width is fixed (HVQ-191), and busy cores add none (HVQ-192), and the depths tell the width in use (HVQ-197)', () => {
  it('[HVQ-190] a group takes the lanes that the others do not use and gives them back (valid, invalid)', () => {
    const busy = { running: 5, waiting: 9 };
    expect(shareOf(13, WIDTHS, { long: NONE, short: busy, prepare: NONE }, 'short')).toBe(13);
    expect(shareOf(13, WIDTHS, { long: busy, short: busy, prepare: busy }, 'short')).toBe(5);
    const wants = { running: 0, waiting: 2 };
    expect(shareOf(13, WIDTHS, { long: NONE, short: busy, prepare: wants }, 'short')).toBe(11);
    expect(shareOf(1, WIDTHS, { long: NONE, short: busy, prepare: NONE }, 'long')).toBe(1);
    const closed = { ...WIDTHS, prepare: 0 };
    expect(shareOf(13, closed, { long: busy, short: busy, prepare: NONE }, 'prepare')).toBe(3);
  });

  it('[HVQ-191] idle cores with a target run more jobs than the fixed width (valid)', async () => {
    const rows = [
      {
        rig: cpuRig({ cpuTarget: TARGET }),
        running: 12,
        firstTold: [{ detail: { target: 0.9, busy: [0.3] } }],
      },
      { rig: cpuRig({}), running: 2, firstTold: [] },
    ];
    for (const { rig, running, firstTold } of rows) {
      const { ask, pass, log, started } = rig;
      const jobs = Array.from({ length: 12 }, async (_each, at) =>
        ask(requestOf(`w-${String(at)}`)),
      );
      await pass(30_000);
      const told = log.events.filter(({ event }) => event === 'heavy-cpu');
      expect(started()).toHaveLength(running);
      expect(told.slice(0, 1)).toMatchObject(firstTold);
      await pass(10 * JOB_MS, JOB_MS / 4);
      await Promise.all(jobs);
    }
  });

  it('[HVQ-192] busy cores keep the lanes of the start (invalid)', async () => {
    const { ask, pass, started } = cpuRig({ cpuTarget: TARGET, share: 0.92 });
    const jobs = Array.from({ length: 12 }, async (_each, at) => ask(requestOf(`w-${String(at)}`)));
    await pass(30_000);
    expect(started()).toHaveLength(3);
    await pass(10 * JOB_MS, JOB_MS / 4);
    await Promise.all(jobs);
  });

  it('[HVQ-197] the depths tell the width that the CPU target gives, and the fixed width with no target (valid, exceptional)', async () => {
    const widthsOf = async (
      options: Parameters<typeof cpuRig>[0],
    ): Promise<(number | undefined)[]> => {
      const { ask, pass, queue } = cpuRig(options);
      const shortWidth = (): number | undefined =>
        queue.depths?.().find(({ group }) => group === 'short')?.width;
      const before = shortWidth();
      const jobs = Array.from({ length: 12 }, async (_each, at) =>
        ask(requestOf(`w-${String(at)}`)),
      );
      await pass(30_000);
      const during = shortWidth();
      await pass(10 * JOB_MS, JOB_MS / 4);
      await Promise.all(jobs);
      return [before, during];
    };
    expect(await widthsOf({})).toStrictEqual([2, 2]);
    const [before, during] = await widthsOf({ cpuTarget: TARGET });
    expect(before).toBe(2);
    expect(during).toBeGreaterThanOrEqual(12);
  });
});
