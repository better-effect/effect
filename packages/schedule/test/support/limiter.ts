import { run, unreachable } from '@better-effect/core';
import type { KeyValueStore, Op } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import type { FakeClock } from '@better-effect/test';
import { limiter } from '../../src/index.ts';
import type { LimiterOptions, RateLimitExceeded } from '../../src/index.ts';
import { scripted, succeed, throwNow } from './ops.ts';

export type Seen = number | string;

export interface Probe {
  readonly clock: FakeClock;
  readonly limited: Op<string, RateLimitExceeded>;
  readonly call: () => Promise<Seen>;
  readonly calls: (count: number) => Promise<readonly Seen[]>;
  readonly rejected: () => Promise<RateLimitExceeded>;
  readonly runs: () => number;
}

export function probeOf(options: LimiterOptions, clock: FakeClock = fakeClock()): Probe {
  return probeWrapped(limiter(options), clock);
}

export function probeWrapped(
  wrap: ReturnType<typeof limiter>,
  clock: FakeClock = fakeClock(),
): Probe {
  const subject = scripted(() => succeed('ran'));
  const limited = wrap(subject.op);
  const call = async (): Promise<Seen> => {
    const outcome = await run(limited, {}, { clock });
    return outcome.kind === 'failure' ? outcome.error.retryAfter : outcome.kind;
  };
  const calls = async (count: number): Promise<readonly Seen[]> => {
    const seen: Seen[] = [];
    for (let i = 0; i < count; i += 1) seen.push(await call());
    return seen;
  };
  const rejected = async (): Promise<RateLimitExceeded> => {
    const outcome = await run(limited, {}, { clock });
    return outcome.kind === 'failure'
      ? outcome.error
      : unreachable(`the call ended ${outcome.kind}`);
  };
  return { call, calls, clock, limited, rejected, runs: subject.runs };
}

export type StoreCall =
  | readonly [method: 'get', key: string]
  | readonly [method: 'set', key: string, ttl: number | undefined];

export interface MemoryStore {
  readonly calls: readonly StoreCall[];
  readonly map: Map<string, string>;
  readonly store: KeyValueStore<string>;
}

export function memoryStore(ready: Promise<unknown> = Promise.resolve()): MemoryStore {
  const calls: StoreCall[] = [];
  const map = new Map<string, string>();
  const store: KeyValueStore<string> = {
    get: async (key) => {
      calls.push(['get', key]);
      await ready;
      return map.get(key);
    },
    set: async (key, value, ttl) => {
      calls.push(['set', key, ttl]);
      await ready;
      map.set(key, value);
    },
    delete: async (key) => {
      await ready;
      return map.delete(key);
    },
  };
  return { calls, map, store };
}

export type StoreMode = 'works' | 'rejects' | 'throws' | 'lookup-throws';

export interface BrokenStore extends MemoryStore {
  readonly breakGet: (mode: StoreMode) => void;
  readonly breakSet: (mode: StoreMode) => void;
  readonly heal: () => void;
}

function inMode<Args extends unknown[], Out>(
  mode: StoreMode,
  works: (...args: Args) => Out,
): (...args: Args) => Out | Promise<never> {
  if (mode === 'lookup-throws') return throwNow(new Error('the lookup failed'));
  return (...args: Args): Out | Promise<never> => {
    if (mode === 'throws') return throwNow(new Error('the store threw'));
    if (mode === 'rejects') return Promise.reject(new Error('the store rejected'));
    return works(...args);
  };
}

export function brokenStore(): BrokenStore {
  const memory = memoryStore();
  let getMode: StoreMode = 'works';
  let setMode: StoreMode = 'works';
  const store: KeyValueStore<string> = {
    get get() {
      return inMode(getMode, memory.store.get);
    },
    get set() {
      return inMode(setMode, memory.store.set);
    },
    delete: memory.store.delete,
  };
  return {
    calls: memory.calls,
    map: memory.map,
    store,
    breakGet: (mode) => {
      getMode = mode;
    },
    breakSet: (mode) => {
      setMode = mode;
    },
    heal: () => {
      getMode = 'works';
      setMode = 'works';
    },
  };
}

export type Answer<T> = (works: () => Promise<T>) => Promise<T>;

export interface Answers {
  readonly get?: readonly Answer<string | undefined>[];
  readonly set?: readonly Answer<unknown>[];
}

export async function asItIs<T>(works: () => Promise<T>): Promise<T> {
  return await works();
}

export async function rejects(): Promise<never> {
  return await Promise.reject(new Error('the store rejected'));
}

export async function unreadable(): Promise<string> {
  return await Promise.resolve('not json');
}

export async function missing(): Promise<string | undefined> {
  return await Promise.resolve<string | undefined>(undefined);
}

export function after<T>(ready: () => Promise<unknown>, answer: Answer<T>): Answer<T> {
  return async (works) => {
    await ready();
    return await answer(works);
  };
}

export function answeringStore(answers: Answers): MemoryStore {
  const memory = memoryStore();
  const gets = [...(answers.get ?? [])];
  const sets = [...(answers.set ?? [])];
  const store: KeyValueStore<string> = {
    get: async (key) => {
      const answer = gets.shift() ?? asItIs;
      return await answer(async () => await memory.store.get(key));
    },
    set: async (key, value, ttl) => {
      const answer = sets.shift() ?? asItIs;
      return await answer(async () => await memory.store.set(key, value, ttl));
    },
    delete: memory.store.delete,
  };
  return { calls: memory.calls, map: memory.map, store };
}
