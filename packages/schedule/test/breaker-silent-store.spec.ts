import { run } from '@better-effect/core';
import type { KeyValueStore } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import type { FakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { reasonOf } from '../../kernel/test/support/ops.ts';
import { observe } from '../../kernel/test/support/probes.ts';
import type { Settled } from '../../kernel/test/support/probes.ts';
import { breaker } from '../src/index.ts';
import type { BreakerRecord } from '../src/index.ts';
import {
  FRESH,
  KEY,
  OPEN,
  bad,
  call,
  gated,
  good,
  storedFields,
  switchable,
} from './support/breaker.ts';
import type { Guard, Switchable, Target } from './support/breaker.ts';
import { flush, throwNow } from './support/ops.ts';

const STORE_LIMIT = 1000;
const STORE_PAUSE = 5000;

function resolved(value: string | number): Settled<string | number> {
  return { state: 'resolved', value };
}

async function seenOf(target: Target, clock: FakeClock): Promise<Settled<string | number>> {
  const seen = observe(call(target, clock));
  await flush();
  return seen();
}

async function silenced(
  clock: FakeClock,
  first: Target,
): Promise<{ readonly guard: Guard; readonly shared: Switchable }> {
  const shared = switchable();
  shared.turn('silent');
  const guard = breaker({ failureThreshold: 1, store: shared.store, key: KEY });
  const pending = call(guard(first), clock);
  await flush();
  await clock.advance(STORE_LIMIT);
  await pending;
  return { guard, shared };
}

function methodsOf({ calls }: Switchable): string[] {
  return calls.map(({ method }) => method);
}

describe('schedule/breaker over a silent store', () => {
  it('[BRK-4433-1] a silent store is asked again 5000 ms after its timeout and not before @DL-171', async () => {
    const clock = fakeClock();
    const { guard, shared } = await silenced(clock, good().op);
    const target = guard(good().op);
    await clock.advance(STORE_PAUSE - 1);
    expect(await seenOf(target, clock)).toStrictEqual(resolved('ok'));
    expect(methodsOf(shared)).toStrictEqual(['get']);
    await clock.advance(1);
    expect(await seenOf(target, clock)).toStrictEqual({ state: 'pending' });
    expect(methodsOf(shared)).toStrictEqual(['get', 'get']);
    await clock.advance(STORE_LIMIT);
  });

  it('[BRK-4433-2] an open breaker rejects without a wait while the silent store rests @DL-171', async () => {
    const clock = fakeClock();
    const { guard, shared } = await silenced(clock, bad().op);
    const next = good();
    const target = guard(next.op);
    await clock.advance(40);
    expect(await seenOf(target, clock)).toStrictEqual(resolved(OPEN - 40));
    await clock.advance(60);
    expect(await seenOf(target, clock)).toStrictEqual(resolved(OPEN - 100));
    expect(next.runs()).toBe(0);
    expect(methodsOf(shared)).toStrictEqual(['get']);
  });

  it('[BRK-4433-3] the first call after the pause goes back to a store that answers again @DL-171', async () => {
    const clock = fakeClock();
    const { guard, shared } = await silenced(clock, bad().op);
    shared.turn('up');
    const target = guard(good().op);
    expect(await seenOf(target, clock)).toStrictEqual(resolved(OPEN));
    expect(methodsOf(shared)).toStrictEqual(['get']);
    await clock.advance(STORE_PAUSE);
    expect(await seenOf(target, clock)).toStrictEqual(resolved('ok'));
    expect(methodsOf(shared)).toStrictEqual(['get', 'get', 'set', 'get']);
    expect(storedFields(shared.map, 'state', 'period', 'failures')).toStrictEqual({
      state: FRESH.state,
      period: FRESH.period,
      failures: FRESH.failures,
    });
  });

  it('[BRK-4433-4] [regression] a store that rejects or throws is asked again at the next call @DL-171', async () => {
    const clock = fakeClock();
    const shared = switchable();
    shared.turn('down');
    const rejected = breaker({ store: shared.store, key: KEY })(good().op);
    expect(await seenOf(rejected, clock)).toStrictEqual(resolved('ok'));
    expect(await seenOf(rejected, clock)).toStrictEqual(resolved('ok'));
    expect(methodsOf(shared)).toStrictEqual(['get', 'get']);

    let reads = 0;
    const refuse = (): never => throwNow(new Error('store is broken'));
    const store: KeyValueStore<BreakerRecord> = {
      get: () => {
        reads += 1;
        return refuse();
      },
      set: refuse,
      delete: refuse,
    };
    const thrown = breaker({ store, key: KEY })(good().op);
    expect(await seenOf(thrown, clock)).toStrictEqual(resolved('ok'));
    expect(await seenOf(thrown, clock)).toStrictEqual(resolved('ok'));
    expect(reads).toBe(2);
  });

  it('[BRK-4433-5] a store that goes silent while the op runs rests after the result is recorded @DL-171', async () => {
    const clock = fakeClock();
    const shared = switchable();
    const guard = breaker({ failureThreshold: 1, store: shared.store, key: KEY });
    const admitted = gated();
    const pending = call(guard(admitted.op), clock);
    await flush();
    shared.turn('silent');
    admitted.end('failure');
    await flush();
    await clock.advance(STORE_LIMIT);
    expect(await pending).toBe('failure');
    const target = guard(good().op);
    await clock.advance(STORE_PAUSE - 1);
    expect(await seenOf(target, clock)).toStrictEqual(resolved(OPEN - STORE_PAUSE + 1));
    expect(methodsOf(shared)).toStrictEqual(['get', 'get']);
    await clock.advance(1);
    expect(await seenOf(target, clock)).toStrictEqual({ state: 'pending' });
    expect(methodsOf(shared)).toStrictEqual(['get', 'get', 'get']);
    await clock.advance(STORE_LIMIT);
  });

  it('[BRK-4433-6] a call that is aborted while it asks starts the pause again @DL-171', async () => {
    const clock = fakeClock();
    const { guard, shared } = await silenced(clock, good().op);
    const target = guard(good().op);
    await clock.advance(STORE_PAUSE);
    const reason = new Error('gone');
    const controller = abortController();
    const pending = run(target, {}, { clock, signal: controller.signal });
    await flush();
    await clock.advance(100);
    controller.abort(reason);
    expect(reasonOf(await pending)).toBe(reason);
    await flush();
    await clock.advance(STORE_PAUSE - 1);
    expect(await seenOf(target, clock)).toStrictEqual(resolved('ok'));
    expect(methodsOf(shared)).toStrictEqual(['get', 'get']);
    await clock.advance(1);
    expect(await seenOf(target, clock)).toStrictEqual({ state: 'pending' });
    expect(methodsOf(shared)).toStrictEqual(['get', 'get', 'get']);
    await clock.advance(STORE_LIMIT);
  });

  it('[BRK-4433-7] a write that is never answered in an outage starts the pause @DL-171', async () => {
    const clock = fakeClock();
    const { guard, shared } = await silenced(clock, good().op);
    const target = guard(good().op);
    await clock.advance(STORE_PAUSE);
    shared.turn('silent-write');
    const asking = call(target, clock);
    await flush();
    await clock.advance(STORE_LIMIT);
    expect(await asking).toBe('ok');
    await clock.advance(STORE_PAUSE - 1);
    expect(await seenOf(target, clock)).toStrictEqual(resolved('ok'));
    expect(methodsOf(shared)).toStrictEqual(['get', 'get', 'set']);
    await clock.advance(1);
    expect(await seenOf(target, clock)).toStrictEqual({ state: 'pending' });
    expect(methodsOf(shared)).toStrictEqual(['get', 'get', 'set', 'get', 'set']);
    await clock.advance(STORE_LIMIT);
  });

  it('[BRK-4433-8] [regression] a clock that shows a time before the pause started asks the store @DL-171', async () => {
    const clock = fakeClock();
    const { guard, shared } = await silenced(clock, good().op);
    await clock.setTime(STORE_LIMIT - 1);
    expect(await seenOf(guard(good().op), clock)).toStrictEqual({ state: 'pending' });
    expect(methodsOf(shared)).toStrictEqual(['get', 'get']);
    await clock.advance(STORE_LIMIT);
  });
});
