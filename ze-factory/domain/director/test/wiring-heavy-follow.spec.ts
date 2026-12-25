import { describe, expect, it } from '@rstest/core';
import { fakeClock, run } from '@better-effect/kernel';
import { memoryLanes } from '@better-effect/zf-heavy-queue';
import type { HeavyRequest } from '@better-effect/zf-heavy-queue';
import { valueOp } from '@better-effect/zf-model';
import { fakeLog } from '@better-effect/zf-testkit';
import { heavyQueueOf } from '../src/loop-heavy.ts';
import { testDeps } from './support/context.ts';

const GATE: HeavyRequest = {
  kind: 'gate',
  slot: 'one',
  issue: 5,
  label: 'one.log',
  gate: 'preflight',
};

describe('follow window of the queue of the loop: unit tests generated from this BDD description: Given a config with or without heavyQueue.followWindowSeconds, When a preflight ended well, Then the long group stays reserved for that many seconds, and with no key or 0 it is free at once (ADWF-01)', () => {
  it('[ADWF-01] the window of the config in seconds keeps the long lane reserved after a preflight, and no key or 0 keeps none (valid, invalid)', async () => {
    const base = testDeps();
    const spareAfter = async (
      followWindowSeconds: number | undefined,
    ): Promise<readonly boolean[]> => {
      const clock = fakeClock({ now: 1_000, sleep: 'virtual' });
      const heavy = {
        ...base.plan.config.heavyQueue,
        width: 1,
        loadLimit: 0,
        staggerSeconds: 0,
        ...(followWindowSeconds === undefined ? {} : { followWindowSeconds }),
      };
      const queue = heavyQueueOf(
        { ...base.plan.config, heavyQueue: heavy },
        { ...base.deps, clock, log: fakeLog(), lanes: memoryLanes, env: {} },
      );
      const done = run(queue.run(GATE, () => false, valueOp('a')));
      await clock.advance(0);
      await done;
      const now = queue.spare?.('long') === true;
      await clock.advance(5_000);
      await clock.advance(30_000);
      return [now, queue.spare?.('long') === true];
    };
    expect(await spareAfter(20)).toStrictEqual([false, true]);
    expect(await spareAfter(undefined)).toStrictEqual([true, true]);
    expect(await spareAfter(0)).toStrictEqual([true, true]);
  });
});
