import { ok, op, run } from '@better-effect/core';
import type { KeyValueStore, Op, OpContext, Result } from '@better-effect/core';
import type { FakeClock } from '@better-effect/test';
import { expect } from '@rstest/core';
import { abortController } from '../../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../../kernel/test/support/deferred.ts';
import { CircuitOpen, breaker } from '../../src/index.ts';
import type { BreakerOptions, BreakerRecord } from '../../src/index.ts';
import { failWith, flush, scripted, succeed, throwNow } from './ops.ts';
import type { Scripted } from './ops.ts';

export { abortAware as untilAborted } from '../../../kernel/test/support/ops.ts';

export const KEY = 'payments';
export const OPEN = 30_000;
export const TRIAL_MS = 10;

export const FRESH: BreakerRecord = Object.freeze({
  state: 'closed',
  period: 0,
  failures: 0,
  openedAt: 0,
  successes: 0,
  trials: Object.freeze([]),
});

export type Target = Op<unknown, unknown>;
export type Guard = ReturnType<typeof breaker>;

export function good(wait?: number): Scripted<number, never> {
  return scripted(() => succeed(1, wait));
}

export function bad(wait?: number): Scripted<never, string> {
  return scripted(() => failWith('x', wait));
}

export function ignoresAbort(): Scripted<number, never> {
  let entered = 0;
  const target: Op<number> = async () => {
    entered += 1;
    return Promise.resolve(ok(1));
  };
  return { op: target, runs: () => entered };
}

export function shown(result: Result<unknown, unknown>): string | number {
  if (result.kind !== 'failure') return result.kind;
  return result.error instanceof CircuitOpen ? result.error.retryAfter : result.kind;
}

export async function call(
  target: Target,
  clock: FakeClock,
  signal?: AbortSignal,
): Promise<string | number> {
  return shown(await run(target, {}, signal === undefined ? { clock } : { clock, signal }));
}

export async function trip(target: Target, clock: FakeClock, times = 5): Promise<void> {
  for (let i = 0; i < times; i += 1) expect(await call(target, clock)).toBe('failure');
}

export async function pastOpen(clock: FakeClock, options: BreakerOptions = {}): Promise<Guard> {
  const guard = breaker(options);
  await trip(guard(bad().op), clock, options.failureThreshold);
  await clock.advance(options.cooldown ?? OPEN);
  return guard;
}

export async function together(
  target: Target,
  clock: FakeClock,
  count: number,
): Promise<(string | number)[]> {
  const pending = Promise.all(Array.from({ length: count }, async () => call(target, clock)));
  await flush();
  await clock.advance(TRIAL_MS);
  return pending;
}

export async function abortMidway(
  target: Target,
  clock: FakeClock,
  reason: unknown,
): Promise<Result<unknown, unknown>> {
  const controller = abortController();
  const pending = run(target, {}, { clock, signal: controller.signal });
  await flush();
  controller.abort(reason);
  return pending;
}

export interface Gated {
  readonly op: Op<number, string>;
  readonly end: (kind: 'ok' | 'failure') => void;
}

export function gated(): Gated {
  const gate = deferred<'ok' | 'failure'>();
  const target = op<{ errors: string }>('gated')(async (
    ctx: OpContext<string, object>,
  ): Promise<number> => {
    const kind = await gate.promise;
    return kind === 'ok' ? 1 : ctx.fail('x');
  });
  return { op: target, end: gate.resolve };
}

export type Mode = 'up' | 'down' | 'read-only' | 'silent' | 'silent-write';

export type StoreCall =
  | { readonly method: 'get' | 'delete'; readonly key: string }
  | { readonly method: 'set'; readonly key: string; readonly value: BreakerRecord };

export interface Switchable {
  readonly map: Map<string, BreakerRecord>;
  readonly store: KeyValueStore<BreakerRecord>;
  readonly calls: readonly StoreCall[];
  readonly turn: (next: Mode) => void;
}

export function switchable(map = new Map<string, BreakerRecord>()): Switchable {
  let mode: Mode = 'up';
  const calls: StoreCall[] = [];
  const answer = async <T>(step: () => T): Promise<T> => {
    await Promise.resolve();
    if (mode === 'down') return throwNow(new Error('store is down'));
    if (mode === 'silent') return deferred<T>().promise;
    return step();
  };
  const store: KeyValueStore<BreakerRecord> = {
    get: async (key) => {
      calls.push({ method: 'get', key });
      return answer(() => map.get(key));
    },
    set: async (key, value) => {
      calls.push({ method: 'set', key, value });
      if (mode === 'read-only') return throwNow(new Error('store is read-only'));
      if (mode === 'silent-write') return deferred<never>().promise;
      return answer(() => map.set(key, value));
    },
    delete: async (key) => {
      calls.push({ method: 'delete', key });
      return answer(() => map.delete(key));
    },
  };
  return {
    map,
    store,
    calls,
    turn: (next): void => {
      mode = next;
    },
  };
}

export function holding(fields: Partial<BreakerRecord>): Switchable {
  return switchable(new Map([[KEY, { ...FRESH, ...fields }]]));
}

export function storedFields(
  map: ReadonlyMap<string, BreakerRecord>,
  ...names: readonly (keyof BreakerRecord)[]
): Record<string, unknown> {
  const record = map.get(KEY);
  return record === undefined ? {} : Object.fromEntries(names.map((name) => [name, record[name]]));
}
