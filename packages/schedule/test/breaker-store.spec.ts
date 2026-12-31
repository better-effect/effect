import { run } from '@better-effect/core';
import type { KeyValueStore } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { reasonOf } from '../../kernel/test/support/ops.ts';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';
import { observe } from '../../kernel/test/support/probes.ts';
import { CircuitOpen, breaker } from '../src/index.ts';
import type { BreakerRecord } from '../src/index.ts';
import {
  FRESH,
  KEY,
  OPEN,
  TRIAL_MS,
  abortMidway,
  bad,
  call,
  gated,
  good,
  holding,
  ignoresAbort,
  pastOpen,
  storedFields,
  switchable,
  together,
  trip,
  untilAborted,
} from './support/breaker.ts';
import { flush, scripted, succeed, throwNow } from './support/ops.ts';

const STORE_LIMIT = 1000;
const STORE_PAUSE = 5000;

function seedRaw(map: Map<string, BreakerRecord>, raw: unknown): void {
  const wide: Map<string, unknown> = map;
  wide.set(KEY, raw);
}

describe('schedule/breaker over a store', () => {
  it('[BRK-07] parallel trials over an asynchronous store run one op', async () => {
    const clock = fakeClock();
    const guard = await pastOpen(clock, { store: switchable().store, key: KEY });
    const trial = good(TRIAL_MS);
    expect(await together(guard(trial.op), clock, 3)).toStrictEqual(['ok', 0, 0]);
    expect(trial.runs()).toBe(1);
  });

  it('[BRK-08] a store that is down leaves memory counters, and its record wins when it answers', async () => {
    const clock = fakeClock();
    const shared = switchable();
    const target = breaker({ store: shared.store, key: KEY })(bad().op);
    await trip(target, clock, 2);
    shared.turn('down');
    await trip(target, clock, 3);
    expect(await call(target, clock)).toBe(OPEN);
    expect(storedFields(shared.map, 'state', 'failures')).toStrictEqual({
      state: 'closed',
      failures: 2,
    });
    shared.turn('up');
    expect(await call(target, clock)).toBe('failure');
    expect(storedFields(shared.map, 'state', 'failures')).toStrictEqual({
      state: 'closed',
      failures: 3,
    });
  });

  it('[BRK-53] a call that the memory admitted changes nothing after the store is back', async () => {
    const clock = fakeClock();
    const shared = switchable();
    shared.turn('down');
    const guard = breaker({ failureThreshold: 1, store: shared.store, key: KEY });
    const admitted = gated();
    const pending = call(guard(admitted.op), clock);
    await flush();
    shared.turn('up');
    expect(await call(guard(good().op), clock)).toBe('ok');
    const recovered = { state: 'closed', period: 0, failures: 0 };
    expect(storedFields(shared.map, 'state', 'period', 'failures')).toStrictEqual(recovered);
    admitted.end('failure');
    expect(await pending).toBe('failure');
    expect(storedFields(shared.map, 'state', 'period', 'failures')).toStrictEqual(recovered);
    expect(await call(guard(good().op), clock)).toBe('ok');
  });

  it('[BRK-09] a store that never answers counts as down after one second', async () => {
    const clock = fakeClock();
    const shared = switchable();
    shared.turn('silent');
    const failing = bad();
    const guard = breaker({ failureThreshold: 1, store: shared.store, key: KEY });
    const target = guard(failing.op);
    const pending = call(target, clock);
    const seen = observe(pending);
    await flush();
    await clock.advance(STORE_LIMIT - 1);
    expect(seen()).toStrictEqual({ state: 'pending' });
    expect(failing.runs()).toBe(0);
    await clock.advance(1);
    expect(await pending).toBe('failure');
    expect(clock.now()).toBe(STORE_LIMIT);
    expect(clock.pending()).toStrictEqual([]);
    shared.turn('down');
    expect(await call(target, clock)).toBe(OPEN);
    expect(failing.runs()).toBe(1);
  });

  it('[BRK-51] a write that is never answered counts as down after one second', async () => {
    const clock = fakeClock();
    const shared = holding({ state: 'open', period: 1 });
    await clock.advance(OPEN);
    shared.turn('silent-write');
    const trial = bad();
    const target = breaker({ store: shared.store, key: KEY })(trial.op);
    const pending = call(target, clock);
    await flush();
    await clock.advance(STORE_LIMIT - 1);
    expect(trial.runs()).toBe(0);
    await clock.advance(1);
    expect(await pending).toBe('failure');
    expect(trial.runs()).toBe(1);
    expect(clock.now()).toBe(OPEN + STORE_LIMIT);
    shared.turn('down');
    expect(await call(target, clock)).toBe(OPEN);
    expect(trial.runs()).toBe(1);
  });

  it('[BRK-10] an abort ends the wait on the store and the op does not run', async () => {
    for (const [mode, reached] of [
      ['silent', ['get']],
      ['silent-write', ['get', 'set']],
    ] as const) {
      const clock = fakeClock();
      const shared = holding({ state: 'open', period: 1 });
      await clock.advance(OPEN);
      shared.turn(mode);
      const unused = ignoresAbort();
      const reason = new Error('gone');
      const controller = abortController();
      const target = breaker({ store: shared.store, key: KEY })(unused.op);
      const pending = run(target, {}, { clock, signal: controller.signal });
      await flush();
      expect(shared.calls.map(({ method }) => method)).toStrictEqual(reached);
      controller.abort(reason);
      expect(reasonOf(await pending)).toBe(reason);
      await flush();
      expect(clock.now()).toBe(OPEN);
      expect(unused.runs()).toBe(0);
    }
  });

  it('[BRK-13] a stored trial of a stopped server frees its slot at its end time', async () => {
    const clock = fakeClock();
    const shared = holding({ state: 'half-open', period: 2, trials: [OPEN] });
    const target = breaker({ store: shared.store, key: KEY })(good().op);
    await clock.advance(OPEN - 1);
    expect(await call(target, clock)).toBe(0);
    await clock.advance(1);
    expect(await call(target, clock)).toBe('ok');
    expect(storedFields(shared.map, 'state', 'period')).toStrictEqual({
      state: 'closed',
      period: 3,
    });
  });

  it('[BRK-14] [regression] in an outage one call asks the store and the others do not wait', async () => {
    const clock = fakeClock();
    const shared = switchable();
    shared.turn('silent');
    const target = breaker({ store: shared.store, key: KEY })(good().op);
    const first = call(target, clock);
    await flush();
    await clock.advance(STORE_LIMIT);
    expect(await first).toBe('ok');
    await clock.advance(STORE_PAUSE);
    const asking = call(target, clock);
    const seen = observe(asking);
    await flush();
    expect(await call(target, clock)).toBe('ok');
    expect(await call(target, clock)).toBe('ok');
    expect(clock.now()).toBe(STORE_LIMIT + STORE_PAUSE);
    expect(seen()).toStrictEqual({ state: 'pending' });
    expect(shared.calls).toStrictEqual([
      { method: 'get', key: KEY },
      { method: 'get', key: KEY },
    ]);
    await clock.advance(STORE_LIMIT);
    expect(await asking).toBe('ok');
  });

  it('[BRK-16] a stored value that is no record or that throws does not stop the call', async () => {
    const noRecords: readonly unknown[] = [
      'junk',
      null,
      7,
      { state: 'open' },
      { ...FRESH, state: 'other' },
      { ...FRESH, state: 'open', openedAt: 'now' },
      { ...FRESH, state: 'open', period: Number.NaN },
      { ...FRESH, state: 'half-open', trials: 'none' },
      { ...FRESH, state: 'half-open', trials: ['soon'] },
    ];
    for (const raw of noRecords) {
      const clock = fakeClock();
      const shared = switchable();
      seedRaw(shared.map, raw);
      const guard = breaker({ store: shared.store, key: KEY });
      expect(await call(guard(good().op), clock)).toBe('ok');
      await trip(guard(bad().op), clock, 1);
      expect(storedFields(shared.map, 'state', 'period', 'failures')).toStrictEqual({
        state: 'closed',
        period: 0,
        failures: 1,
      });
    }
    const unreadable = Object.defineProperty({ ...FRESH }, 'state', {
      get: () => throwNow(new Error('no')),
    });
    const clock = fakeClock();
    const shared = switchable();
    const guard = breaker({ failureThreshold: 1, store: shared.store, key: KEY });
    await trip(guard(bad().op), clock, 1);
    seedRaw(shared.map, unreadable);
    await clock.advance(40);
    expect(await call(guard(good().op), clock)).toBe(OPEN - 40);
    await clock.advance(OPEN - 40);
    expect(await call(guard(good().op), clock)).toBe('ok');
    expect(shared.map.get(KEY)).toBe(unreadable);
  });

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

  it('[BRK-34] an outage starts from the last seen record, so an open breaker stays open', async () => {
    const clock = fakeClock();
    const shared = switchable();
    const failing = bad();
    const target = breaker({ store: shared.store, key: KEY })(failing.op);
    await trip(target, clock);
    shared.turn('down');
    await clock.advance(100);
    expect(await call(target, clock)).toBe(OPEN - 100);
    expect(failing.runs()).toBe(5);
  });

  it('[BRK-35] a failure of a call that the store admitted counts in memory when the store went down', async () => {
    const clock = fakeClock();
    const shared = switchable();
    const guard = breaker({ failureThreshold: 2, store: shared.store, key: KEY });
    await trip(guard(bad().op), clock, 1);
    const admitted = gated();
    const pending = call(guard(admitted.op), clock);
    await flush();
    shared.turn('down');
    admitted.end('failure');
    expect(await pending).toBe('failure');
    expect(await call(guard(good().op), clock)).toBe(OPEN);
  });

  it('[BRK-54] a store that goes silent while the op runs holds its result for one second at most', async () => {
    for (const [mode, reached] of [
      ['silent', ['get', 'get']],
      ['silent-write', ['get', 'get', 'set']],
    ] as const) {
      const clock = fakeClock();
      const shared = switchable();
      const guard = breaker({ failureThreshold: 1, store: shared.store, key: KEY });
      const admitted = gated();
      const pending = call(guard(admitted.op), clock);
      const seen = observe(pending);
      await flush();
      expect(shared.calls.map(({ method }) => method)).toStrictEqual(['get']);
      shared.turn(mode);
      admitted.end('failure');
      await flush();
      expect(shared.calls.map(({ method }) => method)).toStrictEqual(reached);
      await clock.advance(STORE_LIMIT - 1);
      expect(seen()).toStrictEqual({ state: 'pending' });
      await clock.advance(1);
      expect(await pending).toBe('failure');
      expect(clock.now()).toBe(STORE_LIMIT);
      expect(clock.pending()).toStrictEqual([]);
      shared.turn('down');
      const next = good();
      expect(Number(await call(guard(next.op), clock))).toBeGreaterThan(0);
      expect(next.runs()).toBe(0);
    }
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

  it('[BRK-44] a store that refuses each write still lets the memory counters open the breaker', async () => {
    const clock = fakeClock();
    const shared = switchable();
    shared.turn('read-only');
    const guard = breaker({ store: shared.store, key: KEY });
    const failing = bad();
    await trip(guard(failing.op), clock);
    expect(await call(guard(failing.op), clock)).toBe(OPEN);
    expect(failing.runs()).toBe(5);
    shared.turn('up');
    expect(await call(guard(good().op), clock)).toBe('ok');
    expect(storedFields(shared.map, 'state', 'period', 'failures')).toStrictEqual({
      state: 'closed',
      period: 0,
      failures: 0,
    });
  });

  it('[BRK-45] in an outage an open record of the store rejects only after the store takes a write', async () => {
    const clock = fakeClock();
    const shared = holding({ state: 'open', period: 1 });
    const failing = bad();
    const target = breaker({ store: shared.store, key: KEY })(failing.op);
    shared.turn('down');
    await trip(target, clock, 1);
    shared.turn('read-only');
    expect(await call(target, clock)).toBe('failure');
    expect(failing.runs()).toBe(2);
    shared.turn('up');
    expect(await call(target, clock)).toBe(OPEN);
    expect(failing.runs()).toBe(2);
    expect(shared.calls.at(-1)).toStrictEqual({
      method: 'set',
      key: KEY,
      value: { ...FRESH, state: 'open', period: 1 },
    });
    expect(storedFields(shared.map, 'state', 'period')).toStrictEqual({ state: 'open', period: 1 });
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

  it('[BRK-52] a store whose methods throw counts as down', async () => {
    const refuse = (): never => throwNow(new Error('store is broken'));
    const stores: readonly KeyValueStore<BreakerRecord>[] = [
      { get: refuse, set: refuse, delete: refuse },
      { ...switchable().store, set: refuse },
    ];
    for (const store of stores) {
      const clock = fakeClock();
      const failing = bad();
      const target = breaker({ store, key: KEY })(failing.op);
      await trip(target, clock);
      expect(await call(target, clock)).toBe(OPEN);
      expect(failing.runs()).toBe(5);
    }
  });
});
