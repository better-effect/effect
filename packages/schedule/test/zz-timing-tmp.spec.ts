import type { KeyValueStore } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { breaker } from '../src/index.ts';
import type { BreakerOptions, BreakerRecord } from '../src/index.ts';
import { KEY, bad, call, gated, good } from './support/breaker.ts';
import { flush } from './support/ops.ts';

const EPOCH = 1_700_000_000_000;

function modes(): [string, () => BreakerOptions][] {
  return [
    ['memory', () => ({})],
    ['map', () => ({ store: new Map<string, BreakerRecord>(), key: KEY })],
  ];
}

async function tripped(options: BreakerOptions, open: number) {
  const clock = fakeClock({ now: EPOCH });
  const guard = breaker({ ...options, failureThreshold: 1, open });
  expect(await call(guard(bad().op), clock)).toBe('failure');
  return { clock, guard };
}

async function recovery(readWait: number, writeWait: number) {
  const clock = fakeClock();
  const map = new Map<string, BreakerRecord>();
  let down = false;
  let reading = deferred<undefined>();
  let writing = deferred<undefined>();
  let slow = false;
  const store: KeyValueStore<BreakerRecord> = {
    get: async (key) => {
      if (down) throw new Error('down');
      if (slow) await reading.promise;
      return map.get(key);
    },
    set: async (key, value) => {
      if (slow) await writing.promise;
      map.set(key, value);
    },
    delete: async (key) => map.delete(key),
  };
  const guard = breaker({ failureThreshold: 1, open: 1000, store, key: KEY });
  expect(await call(guard(bad().op), clock)).toBe('failure');
  down = true;
  expect(await call(guard(good().op), clock)).toBe(1000);
  down = false;
  slow = true;
  const pending = call(guard(good().op), clock);
  await flush();
  await clock.advance(readWait);
  reading.resolve(undefined);
  await flush();
  await clock.advance(writeWait);
  writing.resolve(undefined);
  return pending;
}

describe('temporary timing checks', () => {
  for (const [mode, options] of modes()) {
    it(`[F-a] a tiny open time rejects at once (${mode})`, async () => {
      const { clock, guard } = await tripped(options(), 0.0001);
      const target = good();
      expect(await call(guard(target.op), clock)).toBe(1);
      expect(target.runs()).toBe(0);
    });

    it(`[F-b] a fractional open time keeps its fraction (${mode})`, async () => {
      const { clock, guard } = await tripped(options(), 1000.0001);
      expect(await call(guard(good().op), clock)).toBe(1001);
      await clock.advance(1000);
      expect(await call(guard(good().op), clock)).toBe(1);
      await clock.advance(1);
      expect(await call(guard(good().op), clock)).toBe('ok');
    });

    it(`[F-c] a stalled trial keeps its slot for the full limit (${mode})`, async () => {
      const { clock, guard } = await tripped(options(), 30_000.0001);
      await clock.advance(30_001);
      const held = gated();
      const pending = call(guard(held.op), clock);
      await flush();
      await clock.advance(30_000);
      expect(await call(guard(good().op), clock)).toBe(0);
      held.end('ok');
      expect(await pending).toBe('ok');
    });
  }

  it('[F-d] the hint of a recovery leaves out the time of the write', async () => {
    expect(await recovery(0, 250)).toBe(750);
    expect(await recovery(100, 250)).toBe(650);
  });
});
