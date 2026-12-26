import type { CallBatch, LoopProbeHooks } from '@better-effect/zf-ports';
import type { DirectorState } from '@better-effect/zf-model';
import { sampleConfig, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { describe, expect, it } from '@rstest/core';
import { build, drive } from './support/drive.ts';
import type { Driven } from './support/drive.ts';

const LAG = Object.freeze({ p50: 1, p99: 20, max: 40, use: 0.5 });
const CALLS: CallBatch = Object.freeze({
  from: 1000,
  calls: Object.freeze([Object.freeze(['git.fetch', 0, 30] as const)]),
  dropped: 0,
});
const STATE: DirectorState = sampleState({
  slots: [
    sampleSlot({ run: sampleRun(), phase: 'running' }),
    sampleSlot({ slot: 'mbp-worker-2', agentId: 'octo/mbp/mbp-worker-2' }),
  ],
});

interface Rig {
  readonly driven: Driven;
  readonly hooks: LoopProbeHooks[];
  readonly events: (name: string) => readonly unknown[];
  readonly stops: () => number;
}

function rig(everySeconds?: number, withProbe = true): Rig {
  const config = {
    ...sampleConfig(),
    ...(everySeconds === undefined ? {} : { gauges: { everySeconds } }),
  };
  const parts = build({}, STATE, undefined, { config });
  const hooks: LoopProbeHooks[] = [];
  let stops = 0;
  let batches: CallBatch[] = [CALLS];
  const probe = {
    start: (given: LoopProbeHooks) => {
      hooks.push(given);
      return () => {
        stops += 1;
      };
    },
  };
  const calls = {
    inFlight: () => 2,
    drain: () => {
      const [batch] = batches;
      batches = [];
      return batch;
    },
  };
  const deps = { ...parts.deps, calls, children: () => 3, ...(withProbe ? { probe } : {}) };
  return {
    driven: drive({ ...parts, deps }),
    hooks,
    stops: () => stops,
    events: (name) =>
      parts.log.events.filter((event) => event.event === name).map((event) => event.detail),
  };
}

async function stop({ driven }: Rig): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined, 40);
}

describe('the gauges of the director: unit tests generated from this BDD description: Given a loop with a probe, When a sample comes, Then one event has the slots, the lanes, the calls, the tick, the loop and the child processes, and the calls since the last one are written once; When the loop was blocked, Then one event tells it; When the key is 0 or there is no probe, Then nothing is written; When the loop ends, Then the probe stops and the last calls are written', () => {
  it('[GAUG-01] a sample writes the gauges and the calls once (valid)', async () => {
    const r = rig();
    await r.driven.tick();
    r.hooks[0]?.onSample(LAG);
    r.hooks[0]?.onSample(LAG);
    expect(r.hooks[0]?.everyMs).toBe(15_000);
    expect(r.events('gauges')).toHaveLength(2);
    expect(r.events('gauges')[0]).toMatchObject({
      slots: { total: 2, busy: 1, free: 1, held: 0 },
      lanes: { long: { running: 0, waiting: 0, oldestMs: 0 }, short: {}, prepare: {} },
      gh: { inFlight: 2 },
      loop: LAG,
      children: 3,
    });
    expect(r.events('call-times')).toStrictEqual([CALLS]);
    await stop(r);
    expect(r.stops()).toBe(1);
  });

  it('[GAUG-02] a blocked loop is one event with its length and its start (valid)', async () => {
    const r = rig(30);
    await r.driven.tick();
    expect(r.hooks[0]?.everyMs).toBe(30_000);
    r.hooks[0]?.onBlocked({ from: 5, ms: 700, more: 1 });
    expect(r.events('loop-blocked')).toStrictEqual([{ from: 5, ms: 700, more: 1 }]);
    await stop(r);
  });

  it('[GAUG-03] with 0 seconds or with no probe there are no gauges (invalid)', async () => {
    for (const r of [rig(0), rig(15, false)]) {
      await r.driven.tick();
      expect(r.hooks).toStrictEqual([]);
      await stop(r);
      expect(r.events('gauges')).toStrictEqual([]);
    }
  });

  it('[GAUG-04] a loop that ends before a sample still writes the calls (exceptional)', async () => {
    const r = rig();
    await r.driven.tick();
    await stop(r);
    expect(r.events('call-times')).toStrictEqual([CALLS]);
  });
});
