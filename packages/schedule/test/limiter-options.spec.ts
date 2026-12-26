import { op, run } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_LIMITER_ALGORITHM, DEFAULT_LIMITER_WAIT, limiter } from '../src/index.ts';
import type { LimiterOptions } from '../src/index.ts';
import { memoryStore, probeOf } from './support/limiter.ts';
import type { MemoryStore, Probe, Seen, StoreCall } from './support/limiter.ts';
import { scripted, succeed, throwNow } from './support/ops.ts';

const OPTION_NAMES: readonly string[] = ['algorithm', 'key', 'limit', 'store', 'wait', 'window'];

const LIMIT_REFUSAL = 'limiter needs a limit of 1 or more, as a safe whole number';
const WINDOW_REFUSAL = 'limiter needs a window of more than 0 finite milliseconds';

function withOptions(changes: Readonly<Record<string, unknown>>): LimiterOptions {
  const options = { limit: 2, window: 1000 };
  for (const [name, value] of Object.entries(changes)) Reflect.set(options, name, value);
  return options;
}

function algorithmRefusal(got: string): string {
  return `limiter needs an algorithm of 'token-bucket' or 'fixed-window', got ${got}`;
}

interface Build {
  readonly build: () => unknown;
  readonly runs: () => number;
}

function buildOf(options: LimiterOptions): Build {
  const subject = scripted(() => succeed('ran'));
  return { build: () => limiter(options)(subject.op), runs: subject.runs };
}

function firstOptions(store: MemoryStore): LimiterOptions {
  return {
    limit: 2,
    window: 1000,
    algorithm: 'fixed-window',
    wait: false,
    store: store.store,
    key: 'first',
  };
}

function laterOptions(store: MemoryStore): Readonly<Record<string, unknown>> {
  return {
    limit: 50,
    window: Number.NaN,
    algorithm: 'sliding',
    wait: true,
    store: store.store,
    key: 'later',
  };
}

async function drainedThenHalfway({ calls, clock }: Probe): Promise<readonly Seen[]> {
  const atStart = await calls(3);
  await clock.advance(500);
  return [...atStart, ...(await calls(1))];
}

const FIRST_STORE_CALLS: readonly StoreCall[] = [
  ['get', 'first'],
  ['set', 'first', 1000],
  ['get', 'first'],
  ['set', 'first', 1000],
  ['get', 'first'],
  ['get', 'first'],
];

describe('schedule/limiter options', () => {
  it('[LMO-01] a limit that is not a positive safe integer is a RangeError that names limit', () => {
    const refused = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1];
    for (const limit of refused) {
      const { build, runs } = buildOf({ limit, window: 1000 });
      expect(build).toThrow(RangeError);
      expect(build).toThrow(new RangeError(LIMIT_REFUSAL));
      expect(runs()).toBe(0);
    }
  });

  it('[LMO-02] a window that is not a positive finite number is a RangeError that names window', () => {
    for (const window of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const { build, runs } = buildOf({ limit: 2, window });
      expect(build).toThrow(RangeError);
      expect(build).toThrow(new RangeError(WINDOW_REFUSAL));
      expect(runs()).toBe(0);
    }
  });

  it('[LMO-03] limit 1, the largest safe integer and a window of 0.5 are accepted', async () => {
    const one = probeOf({ limit: 1, window: 1000 });
    expect(await one.calls(2)).toStrictEqual(['ok', 1000]);
    const largest = probeOf({ limit: Number.MAX_SAFE_INTEGER, window: 1000 });
    expect(await largest.calls(2)).toStrictEqual(['ok', 'ok']);
    const short = probeOf({ limit: 1, window: 0.5 });
    expect(await short.calls(2)).toStrictEqual(['ok', 1]);
  });

  it('[LMO-04] each option is read once at the factory and never at a call', async () => {
    const reads: string[] = [];
    const options = new Proxy(firstOptions(memoryStore()), {
      get: (from, name): unknown => {
        reads.push(String(name));
        return Reflect.get(from, name);
      },
    });
    const { calls } = probeOf(options);
    expect(reads.toSorted()).toStrictEqual(OPTION_NAMES);
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 1000]);
    expect(reads.toSorted()).toStrictEqual(OPTION_NAMES);
  });

  it('[LMO-05] a getter that gives another value at a second read cannot replace the checked value', async () => {
    const first = memoryStore();
    const later = memoryStore();
    const others = laterOptions(later);
    const seen = new Set<PropertyKey>();
    const options = new Proxy(firstOptions(first), {
      get: (from, name): unknown => {
        const source = seen.has(name) ? others : from;
        seen.add(name);
        return Reflect.get(source, name);
      },
    });
    expect(await drainedThenHalfway(probeOf(options))).toStrictEqual(['ok', 'ok', 1000, 500]);
    expect(first.calls).toStrictEqual(FIRST_STORE_CALLS);
    expect(later.calls).toStrictEqual([]);
  });

  it('[LMO-06] a change of limit, window, algorithm, wait, store or key after the factory has no effect', async () => {
    const first = memoryStore();
    const later = memoryStore();
    const options = firstOptions(first);
    const probe = probeOf(options);
    for (const [name, value] of Object.entries(laterOptions(later))) {
      expect(Reflect.set(options, name, value)).toBe(true);
    }
    expect(await drainedThenHalfway(probe)).toStrictEqual(['ok', 'ok', 1000, 500]);
    expect(first.calls).toStrictEqual(FIRST_STORE_CALLS);
    expect(later.calls).toStrictEqual([]);
  });

  it('[LMO-07] an option getter or a proxy trap that throws leaves the factory with the same value and the op never runs', async () => {
    for (const name of OPTION_NAMES) {
      const thrown = new Error(`no ${name}`);
      const withGetter = firstOptions(memoryStore());
      Object.defineProperty(withGetter, name, { get: () => throwNow(thrown) });
      const withTrap = new Proxy(firstOptions(memoryStore()), {
        get: (from, read): unknown => (read === name ? throwNow(thrown) : Reflect.get(from, read)),
      });
      for (const options of [withGetter, withTrap]) {
        const { build, runs } = buildOf(options);
        const outcome = await run(op('build')(async () => Promise.resolve(build())));
        expect(outcome.kind).toBe('defect');
        expect(outcome.kind === 'defect' && outcome.defect).toBe(thrown);
        expect(runs()).toBe(0);
      }
    }
  });

  it('[LMO-08] [regression] the defaults are token-bucket and false', () => {
    expect(DEFAULT_LIMITER_ALGORITHM).toBe('token-bucket');
    expect(DEFAULT_LIMITER_WAIT).toBe(false);
  });

  it('[LMO-09] [DL-388] an unknown algorithm string is a TypeError that names the option, both values and the quoted string, and the op never runs', () => {
    for (const algorithm of ['fixed_window', '', 'Token-Bucket']) {
      const { build, runs } = buildOf(withOptions({ algorithm }));
      expect(build).toThrow(TypeError);
      expect(build).toThrow(new TypeError(algorithmRefusal(`'${algorithm}'`)));
      expect(runs()).toBe(0);
    }
  });

  it('[LMO-10] [DL-388] a number and null show their text, any other algorithm shows only its type, and no method of it runs', () => {
    let ran = 0;
    const refuse = (): never => {
      ran += 1;
      return throwNow(new Error('a method of the algorithm ran'));
    };
    const hostile = { toString: refuse, [Symbol.toPrimitive]: refuse };
    const rows: readonly (readonly [unknown, string])[] = [
      [5, '5'],
      [Number.NaN, 'NaN'],
      [null, 'null'],
      [true, 'boolean'],
      [1n, 'bigint'],
      [Symbol('fixed-window'), 'symbol'],
      [() => 'fixed-window', 'function'],
      [['fixed-window'], 'object'],
      [hostile, 'object'],
    ];
    for (const [algorithm, got] of rows) {
      const { build, runs } = buildOf(withOptions({ algorithm }));
      expect(build).toThrow(TypeError);
      expect(build).toThrow(new TypeError(algorithmRefusal(got)));
      expect(runs()).toBe(0);
    }
    expect(ran).toBe(0);
  });

  it('[LMO-11] [DL-388] an algorithm of undefined and one that is left out act as the token bucket, and both names are accepted', async () => {
    const buckets = [{}, { algorithm: undefined }, { algorithm: 'token-bucket' }];
    for (const changes of buckets) {
      const { calls, clock } = probeOf(withOptions(changes));
      expect(await calls(2)).toStrictEqual(['ok', 'ok']);
      await clock.advance(500);
      expect(await calls(2)).toStrictEqual(['ok', 500]);
    }
    const period = probeOf(withOptions({ algorithm: 'fixed-window' }));
    expect(await period.calls(2)).toStrictEqual(['ok', 'ok']);
    await period.clock.advance(500);
    expect(await period.calls(2)).toStrictEqual([500, 500]);
  });

  it('[LMO-12] a bad limit is reported before a bad window, and a bad window before a bad algorithm', () => {
    const all = buildOf(withOptions({ limit: 0, window: 0, algorithm: 'later' }));
    expect(all.build).toThrow(new RangeError(LIMIT_REFUSAL));
    const two = buildOf(withOptions({ window: 0, algorithm: 'later' }));
    expect(two.build).toThrow(new RangeError(WINDOW_REFUSAL));
    const one = buildOf(withOptions({ algorithm: 'later' }));
    expect(one.build).toThrow(new TypeError(algorithmRefusal("'later'")));
  });
});
