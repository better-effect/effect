import { panic } from '@better-effect/kernel';
import type { LoopBlock, LoopLag } from '@better-effect/zf-ports';
import { describe, expect, it, rstest } from '@rstest/core';
import { LAG_HOST } from '../src/airlocks/lag-host.ts';
import { BLOCKED_MS, LAG_TICK_MS, loopProbe } from '../src/loop-lag.ts';

interface Rig {
  readonly step: (passed: number, active?: number) => void;
  readonly lags: LoopLag[];
  readonly blocks: LoopBlock[];
  readonly stopped: () => boolean;
  readonly stop: () => void;
}

function rig(everyMs = 1000, onBlocked?: () => void): Rig {
  let now = 0;
  let active = 0;
  let look = (): void => undefined;
  let stopped = false;
  const lags: LoopLag[] = [];
  const blocks: LoopBlock[] = [];
  const probe = loopProbe({
    now: () => now,
    wall: () => 1_000_000 + now,
    activeMs: () => active,
    every: (_ms, work) => {
      look = work;
      return () => {
        stopped = true;
      };
    },
  });
  const stop = probe.start({
    everyMs,
    onSample: (lag) => lags.push(lag),
    onBlocked: (block) => {
      onBlocked?.();
      blocks.push(block);
    },
  });
  return {
    lags,
    blocks,
    stop,
    stopped: () => stopped,
    step: (passed, busy = 0) => {
      now += passed;
      active += busy;
      look();
    },
  };
}

describe('the probe of the event loop: unit tests generated from this BDD description: Given a timer that looks each 100 ms, When a look is late because the loop worked, Then the sample has the delay and a long one is told as a blocked loop with its start, at most one each second with the count of the rest; When a look is late because the machine slept, Then nothing is told; When a reader throws, Then the probe goes on', () => {
  it('[LLAG-01] a calm loop gives one sample for each period with no lag and its use (valid)', () => {
    const { step, lags, blocks } = rig();
    for (let look = 0; look < 10; look += 1) step(LAG_TICK_MS, 25);
    expect(lags).toStrictEqual([{ p50: 0, p99: 0, max: 0, use: 0.25 }]);
    expect(blocks).toStrictEqual([]);
  });

  it('[LLAG-02] a loop that worked for 700 ms is told with its start, and the next blocks of that second are counted (valid)', () => {
    const { step, blocks, lags } = rig(60_000);
    step(LAG_TICK_MS);
    step(LAG_TICK_MS + 700, 750);
    step(LAG_TICK_MS + 300, 350);
    step(LAG_TICK_MS + 200, 250);
    step(1000);
    step(LAG_TICK_MS + 400, 450);
    expect(blocks).toStrictEqual([
      { from: 1_000_200, ms: 700, more: 0 },
      { from: 1_002_700, ms: 400, more: 1 },
    ]);
    expect(lags).toStrictEqual([]);
  });

  it('[LLAG-03] a machine that slept is no blocked loop (invalid)', () => {
    const { step, blocks, lags } = rig(1000);
    step(3_600_000, 2);
    expect(blocks).toStrictEqual([]);
    expect(lags[0]?.max).toBe(2);
  });

  it('[LLAG-04] a reader that throws stops neither the timer nor the next look, and the stop ends it (exceptional)', () => {
    const { step, stop, stopped, lags } = rig(1000, () => panic(new Error('no log')));
    expect(() => {
      step(LAG_TICK_MS + BLOCKED_MS, BLOCKED_MS + 50);
    }).not.toThrow();
    step(1000);
    expect(lags).toHaveLength(1);
    stop();
    expect(stopped()).toBe(true);
  });

  it('[LLAG-05] the clock of the machine goes forward, and its timer ends (valid)', async () => {
    rstest.useFakeTimers();
    let looks = 0;
    const end = LAG_HOST.every(LAG_TICK_MS, () => {
      looks += 1;
    });
    await rstest.advanceTimersByTimeAsync(LAG_TICK_MS * 3);
    end();
    await rstest.advanceTimersByTimeAsync(LAG_TICK_MS * 3);
    rstest.useRealTimers();
    expect(looks).toBe(3);
    expect(LAG_HOST.now()).toBeGreaterThan(0);
    expect(LAG_HOST.wall()).toBeGreaterThan(LAG_HOST.now());
    expect(LAG_HOST.activeMs()).toBeGreaterThanOrEqual(0);
  });
});
