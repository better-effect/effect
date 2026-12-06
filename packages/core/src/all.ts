import { err, ok, op, scope, settle } from '@better-effect/kernel';
import { endWith, invoke, isAborted, reportEnding } from '@better-effect/kernel/internal';
import type { EndingKind, ObservedEnding } from '@better-effect/kernel/internal';
import type {
  AllOptions,
  DepsOfAll,
  ErrorOf,
  MemberOf,
  Op,
  OpCollection,
  OpResult,
  ResultsOf,
  Result,
  RunContext,
  Scope,
  SpawnOptions,
  Task,
  ValuesOf,
} from '@better-effect/kernel';
import { refuseInvalidConcurrency } from './airlocks/all.ts';

export { INVALID_CONCURRENCY_MESSAGE } from './airlocks/all.ts';

export const UNBOUNDED_CONCURRENCY = 'unbounded';

type AnyRun = Op<unknown, unknown, unknown>;
type Mode = 'all' | 'settled';
type Racers = Scope<never, unknown>;
type Racer = Task<Result<unknown, unknown>, never>;
type Verdict = OpResult<unknown, unknown>;
type Slot = OpResult<unknown, unknown> | undefined;

interface Entry {
  readonly index: number;
  readonly key: PropertyKey | undefined;
  readonly op: AnyRun;
}

interface Source {
  next(): Entry | undefined;
  readonly keys: PropertyKey[] | undefined;
}

interface Plan {
  readonly settled: boolean;
  readonly source: Source;
  readonly limit: number;
  readonly ctx: RunContext | undefined;
  readonly caller: AbortSignal | undefined;
}

function limitOf(options: AllOptions | undefined): number {
  const wanted: unknown = options?.concurrency;
  if (wanted === undefined || wanted === UNBOUNDED_CONCURRENCY) {
    return Number.POSITIVE_INFINITY;
  }
  if (typeof wanted === 'number' && Number.isSafeInteger(wanted) && wanted > 0) {
    return wanted;
  }
  return refuseInvalidConcurrency();
}

function listSource(ops: readonly AnyRun[], keys: PropertyKey[] | undefined): Source {
  let position = 0;
  return {
    keys,
    next() {
      const index = position;
      const target = ops[index];
      if (target === undefined) {
        return undefined;
      }
      position += 1;
      return { index, key: keys?.[index], op: target };
    },
  };
}

function sourceOf(input: unknown): Source {
  if (Array.isArray(input)) {
    return listSource(input as AnyRun[], undefined);
  }
  const iterable = input as { readonly [Symbol.iterator]?: () => Iterator<AnyRun> };
  if (typeof iterable[Symbol.iterator] === 'function') {
    const iterator = (input as Iterable<AnyRun>)[Symbol.iterator]();
    let index = 0;
    return {
      keys: undefined,
      next() {
        const step = iterator.next();
        if (step.done === true) {
          return undefined;
        }
        const entry: Entry = { index, key: undefined, op: step.value };
        index += 1;
        return entry;
      },
    };
  }
  const record = input as Record<PropertyKey, AnyRun>;
  const keys = Reflect.ownKeys(record).filter((key) =>
    Object.prototype.propertyIsEnumerable.call(record, key),
  );
  return listSource(
    keys.map((key) => record[key] as AnyRun),
    keys,
  );
}

function shapeOf(
  slots: readonly Slot[],
  keys: PropertyKey[] | undefined,
  settled: boolean,
): unknown {
  const values = slots.map((slot) => {
    if (settled) {
      return slot;
    }
    return slot !== undefined && slot.kind === 'ok' ? slot.value : undefined;
  });
  if (keys === undefined) {
    return values;
  }
  const shaped: Record<PropertyKey, unknown> = {};
  keys.forEach((key, i) => {
    shaped[key] = values[i];
  });
  return shaped;
}

function endingValue(ended: Result<unknown, unknown>): unknown {
  switch (ended.kind) {
    case 'ok':
      return ended.value;
    case 'failure':
      return ended.error;
    case 'defect':
      return ended.defect;
    case 'aborted':
      return ended.reason;
    default:
      return ended satisfies never;
  }
}

function lostOf(ended: Result<unknown, unknown>): readonly unknown[] {
  return ended.kind === 'ok' ? [] : (ended.errors ?? []);
}

function endingsOf(
  observed: ObservedEnding[],
  producerErrors: readonly unknown[],
  caller: AbortSignal | undefined,
  isComplete: () => boolean,
): ObservedEnding[] {
  const hasDefect = observed.some((ending) => ending.kind === 'defect');
  for (const producerError of producerErrors) {
    observed.push({ kind: hasDefect ? 'failure' : 'defect', value: producerError });
  }
  const firstAborted = observed.find((ending) => ending.kind === 'aborted');
  const endings = observed.filter((ending) => ending.kind !== 'aborted' || ending === firstAborted);
  if (isAborted(caller) && firstAborted === undefined && !isComplete()) {
    endings.push({ kind: 'aborted', value: caller?.reason });
  }
  return endings;
}

async function runGroup(racers: Racers, plan: Plan): Promise<Verdict> {
  const { settled, source, limit, ctx, caller } = plan;
  const slots: Slot[] = [];
  const observed: ObservedEnding[] = [];
  const producerErrors: unknown[] = [];
  const live = new Set<Racer>();
  const watchers: Promise<void>[] = [];
  const options: SpawnOptions = caller === undefined ? {} : { signal: caller };
  let ownReason: { readonly value: unknown } | undefined;
  let started = 0;
  let finished = 0;
  let exhausted = false;
  let stopping = false;

  const isComplete = (): boolean => exhausted && finished === started && observed.length === 0;
  const halted = (): boolean => stopping || isAborted(caller);
  const abortReason = (): { readonly value: unknown } | undefined =>
    ownReason ?? (isAborted(caller) ? { value: caller?.reason } : undefined);
  const stop = (value: unknown): void => {
    if (stopping) {
      return;
    }
    stopping = true;
    if (!isAborted(caller)) {
      ownReason = { value };
      for (const racer of live) {
        racer.abort(value);
      }
    }
  };
  const record = (kind: EndingKind, value: unknown, errors: readonly unknown[]): void => {
    if (errors.length > 0) {
      reportEnding(ctx, { kind, value, errors });
    }
    observed.push({ kind, value });
  };
  const onThrown = (thrown: unknown, errors: readonly unknown[]): void => {
    const reason = abortReason();
    if (reason !== undefined && Object.is(reason.value, thrown)) {
      if (ownReason === undefined) {
        record('aborted', thrown, errors);
        stop(thrown);
      }
      return;
    }
    record('defect', thrown, errors);
    stop(thrown);
  };
  const onEnded = (entry: Entry, ended: Result<unknown, unknown>): void => {
    if (ended.kind === 'defect' || ended.kind === 'aborted') {
      onThrown(endingValue(ended), lostOf(ended));
      return;
    }
    finished += 1;
    if (ended.kind === 'ok') {
      slots[entry.index] = ok(ended.value);
      return;
    }
    slots[entry.index] = err(ended.error);
    if (!settled) {
      record('failure', ended.error, lostOf(ended));
      stop(ended.error);
    }
  };
  const begin = (entry: Entry): void => {
    started += 1;
    const racer = racers.spawn(settle(entry.op), options);
    live.add(racer);
    watchers.push(watch(racer, entry));
  };
  const fill = (): void => {
    while (!halted() && live.size < limit) {
      const entry = source.next();
      if (entry === undefined) {
        exhausted = true;
        return;
      }
      begin(entry);
    }
  };
  const launch = async (): Promise<void> => {
    const input = op('all-input')(async () => {
      fill();
      return Promise.resolve();
    });
    const filled = await invoke(settle(input), {}, {});
    const ended = filled.kind === 'ok' ? filled.value : filled;
    if (ended.kind !== 'ok') {
      producerErrors.push(endingValue(ended));
      stop(endingValue(ended));
    }
  };
  async function watch(racer: Racer, entry: Entry): Promise<void> {
    const outcome = await racer.done;
    live.delete(racer);
    onEnded(entry, outcome.kind === 'ok' ? outcome.value : outcome);
    await launch();
  }
  const drain = async (): Promise<void> => {
    for (let pending = watchers.splice(0); pending.length > 0; pending = watchers.splice(0)) {
      await Promise.all(pending);
    }
  };

  await launch();
  await drain();
  const endings = endingsOf(observed, producerErrors, caller, isComplete);
  if (endings.length === 0) {
    return ok(shapeOf(slots, source.keys, settled));
  }
  return endWith(ctx, endings);
}

async function runCollection(
  mode: Mode,
  input: unknown,
  options: AllOptions | undefined,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<Verdict> {
  const limit = limitOf(options);
  const source = sourceOf(input);
  const settled = mode === 'settled';
  const { signal: caller, ...inner } = ctx ?? {};
  if (source.keys !== undefined && source.keys.length === 0) {
    return ok(shapeOf([], source.keys, settled));
  }
  caller?.throwIfAborted();
  const plan: Plan = { settled, source, limit, ctx, caller };
  const outcome = await invoke(
    scope<Verdict, never, unknown>(async (racers) => runGroup(racers, plan), { onExit: 'join' }),
    deps,
    inner,
  );
  return outcome.kind === 'ok' ? outcome.value : outcome;
}

export function all<const T extends OpCollection>(
  ops: T,
  options?: AllOptions,
): NoInfer<Op<ValuesOf<T>, ErrorOf<MemberOf<T>>, DepsOfAll<T>>>;
export function all<A, E, R>(
  ops: Iterable<Op<A, E, R>>,
  options?: AllOptions,
): NoInfer<Op<A[], E, R>>;
export function all(ops: unknown, options?: AllOptions): Op<unknown, unknown, never> {
  return async (deps: unknown, ctx?: RunContext) => runCollection('all', ops, options, deps, ctx);
}

export function allSettled<const T extends OpCollection>(
  ops: T,
  options?: AllOptions,
): NoInfer<Op<ResultsOf<T>, never, DepsOfAll<T>>>;
export function allSettled<A, E, R>(
  ops: Iterable<Op<A, E, R>>,
  options?: AllOptions,
): NoInfer<Op<Result<A, E>[], never, R>>;
export function allSettled(ops: unknown, options?: AllOptions): Op<unknown, never, never> {
  return async (deps: unknown, ctx?: RunContext) =>
    runCollection('settled', ops, options, deps, ctx) as Promise<OpResult<unknown, never>>;
}
