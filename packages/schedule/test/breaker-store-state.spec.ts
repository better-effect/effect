import { run } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { reasonOf } from '../../kernel/test/support/ops.ts';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';
import { CircuitOpen, breaker } from '../src/index.ts';
import type { BreakerRecord } from '../src/index.ts';
import {
  KEY,
  OPEN,
  TRIAL_MS,
  abortMidway,
  bad,
  call,
  good,
  holding,
  pastOpen,
  storedFields,
  switchable,
  together,
  trip,
  untilAborted,
} from './support/breaker.ts';
import { scripted, succeed, throwNow } from './support/ops.ts';

describe('schedule/breaker over a store', () => {
  it('[BRK-29] the state is stored under the key, and CircuitOpen names the key', async () => {
    const clock = fakeClock();
    const shared = switchable();
    const options = { failureThreshold: 2, open: 1200, store: shared.store, key: KEY };
    const target = breaker(options)(bad().op);
    await trip(target, clock, 1);
    await clock.advance(40);
    await trip(target, clock, 1);
    expect([...shared.map.keys()]).toStrictEqual([KEY]);
    expect(storedFields(shared.map, 'state', 'period', 'openedAt', 'trials')).toStrictEqual({
      state: 'open',
      period: 1,
      openedAt: 40,
      trials: [],
    });
    const wire = JSON.stringify(shared.map.get(KEY));
    expect(JSON.parse(wire)).toStrictEqual(shared.map.get(KEY));
    const error = assertFailure(await run(target, {}, { clock }));
    if (!(error instanceof CircuitOpen)) return throwNow(new Error('expected a CircuitOpen'));
    expect(error.toJSON()).toStrictEqual({
      name: 'CircuitOpen',
      key: KEY,
      retryAfter: 1200,
      message: 'circuit is open, retry in 1200 ms',
    });
    expect([...new Set(shared.calls.map(({ key }) => key))]).toStrictEqual([KEY]);
  });

  it('[BRK-30] two breaker values over one store and one key share the state', async () => {
    const clock = fakeClock();
    const { store } = switchable();
    const first = breaker({ store, key: KEY });
    const second = breaker({ store, key: KEY });
    await trip(first(bad().op), clock, 3);
    await trip(second(bad().op), clock, 2);
    expect(await call(first(good().op), clock)).toBe(OPEN);
    expect(await call(second(good().op), clock)).toBe(OPEN);
  });

  it('[BRK-31] two keys in one store do not affect each other', async () => {
    const clock = fakeClock();
    const shared = switchable();
    const payments = breaker({ failureThreshold: 2, store: shared.store, key: KEY });
    const search = breaker({ failureThreshold: 2, store: shared.store, key: 'search' });
    await trip(payments(bad().op), clock, 2);
    await trip(search(bad().op), clock, 1);
    expect(await call(search(good().op), clock)).toBe('ok');
    expect(await call(payments(good().op), clock)).toBe(OPEN);
    expect([...shared.map.keys()].toSorted()).toStrictEqual([KEY, 'search']);
  });

  it('[BRK-32] a Map works as the store', async () => {
    const clock = fakeClock();
    const store = new Map<string, BreakerRecord>();
    const guard = breaker({ store, key: KEY });
    await trip(guard(bad().op), clock);
    expect(await call(guard(good().op), clock)).toBe(OPEN);
    await clock.advance(OPEN);
    expect(await call(guard(good().op), clock)).toBe('ok');
    expect(storedFields(store, 'state', 'period')).toStrictEqual({ state: 'closed', period: 3 });
  });

  it('[BRK-33] a trial goes on when the store refuses the write of its slot', async () => {
    const clock = fakeClock();
    const shared = holding({ state: 'open', period: 1 });
    shared.turn('read-only');
    await clock.advance(OPEN);
    const trial = scripted(() => succeed('done'));
    const target = breaker({ store: shared.store, key: KEY })(trial.op);
    expect(await run(target, {}, { clock })).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(trial.runs()).toBe(1);
  });

  it('[BRK-36] an aborted trial gives its slot back in the store', async () => {
    const clock = fakeClock();
    const shared = switchable();
    const guard = await pastOpen(clock, { store: shared.store, key: KEY });
    const reason = new Error('gone');
    expect(reasonOf(await abortMidway(guard(untilAborted()), clock, reason))).toBe(reason);
    const taken = shared.calls.flatMap((one) => (one.method === 'set' ? [one.value.trials] : []));
    expect(taken.slice(-2)).toStrictEqual([[OPEN * 2], []]);
    expect(storedFields(shared.map, 'state', 'period', 'successes', 'trials')).toStrictEqual({
      state: 'half-open',
      period: 2,
      successes: 0,
      trials: [],
    });
    expect(await call(guard(good().op), clock)).toBe('ok');
  });

  it('[BRK-37] a success while closed with no failure writes nothing', async () => {
    const shared = switchable();
    const target = breaker({ store: shared.store, key: KEY })(good().op);
    expect(await call(target, fakeClock())).toBe('ok');
    expect(shared.calls.filter(({ method }) => method !== 'get')).toStrictEqual([]);
    expect(shared.map.size).toBe(0);
  });

  it('[BRK-46] a lower halfOpenTrials over a stored half-open record still admits a trial', async () => {
    const clock = fakeClock();
    const { map, store } = switchable();
    const before = await pastOpen(clock, { store, key: KEY, halfOpenTrials: 3 });
    expect(await call(before(good().op), clock)).toBe('ok');
    expect(storedFields(map, 'state', 'successes', 'trials')).toStrictEqual({
      state: 'half-open',
      successes: 1,
      trials: [],
    });
    const trial = good();
    const after = breaker({ store, key: KEY, halfOpenTrials: 1 })(trial.op);
    expect(await call(after, clock)).toBe('ok');
    expect(trial.runs()).toBe(1);
    expect(storedFields(map, 'state')).toStrictEqual({ state: 'closed' });
  });

  it('[BRK-47] a trial over such a record runs alone, and its failure reopens the breaker', async () => {
    const clock = fakeClock();
    const shared = holding({ state: 'half-open', period: 2, successes: 2 });
    const trial = bad(TRIAL_MS);
    const target = breaker({ store: shared.store, key: KEY, halfOpenTrials: 1 })(trial.op);
    expect(await together(target, clock, 3)).toStrictEqual(['failure', 0, 0]);
    expect(trial.runs()).toBe(1);
    expect(storedFields(shared.map, 'state', 'period', 'openedAt')).toStrictEqual({
      state: 'open',
      period: 3,
      openedAt: TRIAL_MS,
    });
    expect(await call(target, clock)).toBe(OPEN);
  });
});
